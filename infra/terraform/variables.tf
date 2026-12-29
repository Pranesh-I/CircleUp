variable "instance_type" {
  description = "2 processors and 8 GB. The whole stack needs about 2 GB while nobody uses it."
  type        = string
  default     = "m7i-flex.large"
  validation {
    condition     = contains(["m7i-flex.large", "t3.large", "t3a.large"], var.instance_type)
    error_message = "Only the types whose price was checked."
  }
}

variable "disk_gb" {
  type    = number
  default = 40
}
