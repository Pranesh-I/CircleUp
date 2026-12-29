output "address" {
  value = aws_eip.server.public_ip
}

output "instance_id" {
  value = aws_instance.server.id
}

output "deploy_bucket" {
  value = aws_s3_bucket.deploy.bucket
}
