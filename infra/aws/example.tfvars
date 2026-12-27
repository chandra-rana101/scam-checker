# Copy to my.tfvars and fill in. my.tfvars is never uploaded.
region      = "us-east-1"
image       = "ghcr.io/YOUR-NAME/scam-checker:v1.0.0"
alert_email = "you@example.com"

# AI through Bedrock. Check that the model exists in your region.
# Leave empty to run without AI.
ai_model_id = "openai.gpt-oss-120b-1:0"

monthly_budget_usd = 50
