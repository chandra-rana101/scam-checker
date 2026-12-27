resource "aws_cloudwatch_log_group" "app" {
  name              = "/ecs/${var.name}"
  retention_in_days = 14
}

resource "aws_ecs_cluster" "main" {
  name = var.name
}

resource "aws_ecs_task_definition" "app" {
  family                   = var.name
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.start.arn
  task_role_arn            = aws_iam_role.app.arn

  container_definitions = jsonencode([{
    name         = "web"
    image        = var.image
    essential    = true
    portMappings = [{ containerPort = 8080 }]
    environment = [for key, value in {
      AI_PROVIDER      = var.ai_model_id == "" ? "" : "bedrock"
      AI_MODEL         = var.ai_model_id
      AWS_REGION       = var.region
      AI_DAILY_LIMIT   = tostring(var.ai_daily_limit)
      AI_VISITOR_LIMIT = tostring(var.ai_visitor_limit)
      TRUSTED_PROXIES  = "2" # CloudFront and the load balancer
    } : { name = key, value = value }]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.app.name
        awslogs-region        = var.region
        awslogs-stream-prefix = "web"
      }
    }
  }])
}

# One copy only: the AI limits are counted in the app's memory, so two copies
# would each allow the full limit.
resource "aws_ecs_service" "app" {
  name            = var.name
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  # Puts the old version back if the new one does not start
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = aws_subnet.public[*].id
    security_groups  = [aws_security_group.app.id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.app.arn
    container_name   = "web"
    container_port   = 8080
  }

  depends_on = [aws_lb_listener.http]
}

# --- Permissions ------------------------------------------------------------

locals {
  only_ecs = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
    }]
  })
}

# Used by AWS to start the app and write its logs
resource "aws_iam_role" "start" {
  name               = "${var.name}-start"
  assume_role_policy = local.only_ecs
}

resource "aws_iam_role_policy" "logs" {
  name = "write-logs"
  role = aws_iam_role.start.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource = "${aws_cloudwatch_log_group.app.arn}:*"
    }]
  })
}

# Used by the app itself. It may use one AI model and nothing else.
resource "aws_iam_role" "app" {
  name               = "${var.name}-app"
  assume_role_policy = local.only_ecs
}

resource "aws_iam_role_policy" "one_model" {
  count = var.ai_model_id == "" ? 0 : 1
  name  = "use-one-ai-model"
  role  = aws_iam_role.app.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "bedrock:InvokeModel"
      Resource = "arn:aws:bedrock:${var.region}::foundation-model/${var.ai_model_id}"
    }]
  })
}
