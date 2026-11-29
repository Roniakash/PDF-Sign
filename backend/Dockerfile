# ── Backend Dockerfile ────────────────────────────────────────────────────────
FROM python:3.11-slim

# Prevent .pyc files and enable stdout/stderr flushing
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Install system dependencies required by PyMuPDF, plus LibreOffice,
# which converts Word / Excel / PowerPoint files to PDF
RUN apt-get update && apt-get install -y --no-install-recommends \
        libgl1 \
        libglib2.0-0 \
        libreoffice-writer \
        libreoffice-calc \
        libreoffice-impress \
        fonts-liberation \
        fonts-dejavu \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies first (layer cache)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application source
COPY . .

# Create temp directory used for intermediate files
RUN mkdir -p /app/temp

EXPOSE 8012

# Several worker processes share the load (set WEB_CONCURRENCY to roughly the number of CPU cores).
# For hot-reload while developing, override the command: see docker-compose.yml.
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port 8012 --workers ${WEB_CONCURRENCY:-4}"]
