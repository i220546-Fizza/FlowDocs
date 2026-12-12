# One image for the API, the worker, the scheduler and migrations.
FROM python:3.13-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends tesseract-ocr \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY backend/ /srv/
RUN pip install --no-cache-dir -c requirements.lock -e . \
  && useradd --uid 10001 --create-home flowdocs \
  && mkdir -p /data/files \
  && chown -R flowdocs /data
USER flowdocs
ENV FLOWDOCS_STORAGE_DIR=/data/files PYTHONUNBUFFERED=1
EXPOSE 8000
# Only the web container can reach this port, so its forwarded client address is trusted.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", \
     "--proxy-headers", "--forwarded-allow-ips", "*"]
