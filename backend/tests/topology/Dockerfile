FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2
WORKDIR /opt/ao
COPY inert_service.py /opt/ao/inert_service.py
USER 10001:10001
ENTRYPOINT ["python", "-I", "-B", "/opt/ao/inert_service.py"]
