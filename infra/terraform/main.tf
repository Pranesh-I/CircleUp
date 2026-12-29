# One server for the review of CircleUp (CU-236). Everything that costs money is in this file.

data "aws_caller_identity" "me" {}

data "aws_vpc" "default" {
  default = true
}

# Ubuntu 24.04 from Canonical.
data "aws_ssm_parameter" "ubuntu" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id"
}

resource "aws_security_group" "server" {
  name        = "circleup-server"
  description = "CircleUp: web, photos and calls"
  vpc_id      = data.aws_vpc.default.id
}

locals {
  # Everything else is closed, SSH too. Pranesh gets in through Session Manager.
  open = {
    http       = { protocol = "tcp", from = 80, to = 80 } # only leads to https, and proves the certificate
    https      = { protocol = "tcp", from = 443, to = 443 }
    https_quic = { protocol = "udp", from = 443, to = 443 }
    calls_tcp  = { protocol = "tcp", from = 7881, to = 7881 }
    calls_turn = { protocol = "udp", from = 3478, to = 3478 }
    calls_udp  = { protocol = "udp", from = 50000, to = 50099 }
  }
}

resource "aws_vpc_security_group_ingress_rule" "open" {
  for_each          = local.open
  security_group_id = aws_security_group.server.id
  description       = each.key
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = each.value.protocol
  from_port         = each.value.from
  to_port           = each.value.to
}

resource "aws_vpc_security_group_egress_rule" "all" {
  security_group_id = aws_security_group.server.id
  description       = "Updates, Cognito, Firebase, mail and map"
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

# The images and settings for the server. No photos and no secrets.
resource "aws_s3_bucket" "deploy" {
  bucket        = "circleup-deploy-${data.aws_caller_identity.me.account_id}"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "deploy" {
  bucket                  = aws_s3_bucket.deploy.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "deploy" {
  bucket = aws_s3_bucket.deploy.id
  rule {
    id     = "forget"
    status = "Enabled"
    filter {}
    expiration {
      days = 7
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}

resource "aws_iam_role" "server" {
  name = "circleup-server"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ec2.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "session_manager" {
  role       = aws_iam_role.server.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy" "read_deploy" {
  name = "read-deploy"
  role = aws_iam_role.server.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.deploy.arn}/*" },
      { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.deploy.arn },
    ]
  })
}

resource "aws_iam_instance_profile" "server" {
  name = "circleup-server"
  role = aws_iam_role.server.name
}

resource "aws_instance" "server" {
  ami                    = data.aws_ssm_parameter.ubuntu.insecure_value
  instance_type          = var.instance_type
  iam_instance_profile   = aws_iam_instance_profile.server.name
  vpc_security_group_ids = [aws_security_group.server.id]
  user_data              = file("${path.module}/first-start.sh")

  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 1 # containers cannot reach it, and so cannot use the server's role
  }

  # t3 servers may otherwise use more processor time than they saved up, for money.
  dynamic "credit_specification" {
    for_each = startswith(var.instance_type, "t3") ? [1] : []
    content {
      cpu_credits = "standard"
    }
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = var.disk_gb
    encrypted   = true
  }

  lifecycle {
    # A newer Ubuntu image or start script must not replace the server and its data.
    ignore_changes = [ami, user_data]
  }

  tags = { Name = "circleup" }
}

resource "aws_eip" "server" {
  instance = aws_instance.server.id
  domain   = "vpc"
  tags     = { Name = "circleup" }
}
