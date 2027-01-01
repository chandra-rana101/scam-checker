"""Uses a pretend AWS answer. Real Bedrock is not called."""

import boto3
import pytest
from botocore.stub import ANY, Stubber

from app.checker import ai
from app.checker.score import check


@pytest.fixture
def bedrock(monkeypatch):
    client = boto3.client("bedrock-runtime", region_name="us-east-1", aws_access_key_id="fake", aws_secret_access_key="fake")
    monkeypatch.setattr(boto3, "client", lambda *args, **kwargs: client)
    monkeypatch.setenv("AI_PROVIDER", "bedrock")
    monkeypatch.setenv("AI_MODEL", "pretend")
    monkeypatch.setattr(ai, "daily", ai.DailyLimit())
    with Stubber(client) as stub:
        yield stub


def test_bedrock_finds_a_trick(bedrock):
    content = [{"reasoningContent": {"reasoningText": {"text": "{thinking}"}}}, {"text": '{"understood": true, "language": "ne", "tricks": ["asks_for_secret"]}'}]
    bedrock.add_response(
        "converse",
        {"output": {"message": {"role": "assistant", "content": content}}, "stopReason": "end_turn",
         "usage": {"inputTokens": 1, "outputTokens": 1, "totalTokens": 2}, "metrics": {"latencyMs": 1}},
        {"modelId": "pretend", "system": ANY, "inferenceConfig": ANY,
         "messages": [{"role": "user", "content": [{"text": '{"message": "Call [PHONE]", "official_websites": [], "already_found": []}'}]}]},
    )
    result = check("Call 9800000000", use_ai=True)
    assert result["risk"] == "HIGH RISK" and result["language"] == "ne"


def test_bedrock_failure_falls_back(bedrock):
    bedrock.add_client_error("converse", "AccessDeniedException")
    assert check("Call me", use_ai=True)["ai"] == "no_answer"
