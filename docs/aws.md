# Run it on AWS

> **Not tested on a real AWS account yet.** Terraform's checks pass, but the first real run may need fixes.

## What you need

- An AWS account with two-step login and a bank card
- [Terraform](https://developer.hashicorp.com/terraform/install) 1.9 or newer
- The [AWS CLI](https://docs.aws.amazon.com/cli/), signed in. Do not use root account keys.
- A public Docker image of this project (see "Publish the image" below)

## What it creates

```
Visitor -> CloudFront (HTTPS) -> private load balancer -> app on ECS Fargate -> Bedrock (AI)
```

It also creates logs, two alarms, a budget email and a network. There is no database, because nothing is saved.

**It costs money while it exists, even with no visitors.** Check the [AWS calculator](https://calculator.aws/) for one Application Load Balancer, one Fargate task (0.25 vCPU, 0.5 GB), one public IPv4 address and Bedrock use. The budget email does **not** stop the spending.

## Start

```
cd infra/aws
cp example.tfvars my.tfvars        # fill it in
terraform init
terraform apply -var-file=my.tfvars
```

Read the plan before you type `yes`. Terraform shows the website address at the end.

## You must do this yourself

- [ ] Click **Confirm subscription** in the email from AWS, or you get no alarms.
- [ ] Check that your AI model exists in your region. Some models need a form in the Bedrock console first.
- [ ] If CloudFront says your account must be verified, contact AWS support.

## Use your own domain (optional)

1. In AWS Certificate Manager, choose region **us-east-1** and request a certificate for `check.example.com`.
2. Add the DNS record it shows, and wait until the certificate is **Issued**.
3. Put `domain` and `certificate_arn` in `my.tfvars` and apply again.
4. Point a CNAME record for your domain to the `dns_target` that Terraform shows.

## Update

Change the version at the end of `image` in `my.tfvars` and apply again. If the new version does not start, ECS puts the old one back.

## Delete everything

```
terraform destroy -var-file=my.tfvars
```

Then look in the AWS console to make sure nothing is left. Deleting CloudFront can take several minutes.

## Publish the image

Push a version tag, such as `v1.0.0`, to your copy on GitHub. The `publish` workflow builds `ghcr.io/YOUR-NAME/scam-checker:v1.0.0`. Then open the package on GitHub and make it **public**.
