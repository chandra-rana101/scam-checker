FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8080
WORKDIR /srv

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Only what the app needs. Settings and keys are given when it starts.
COPY app ./app
COPY data ./data

RUN useradd --no-create-home --uid 10001 scam
USER 10001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD python -c "import os, urllib.request as u; u.urlopen('http://127.0.0.1:' + os.environ['PORT'] + '/healthz', timeout=4)"

CMD exec gunicorn app.web:app --bind "0.0.0.0:${PORT}" --threads 4 --worker-tmp-dir /dev/shm --no-control-socket
