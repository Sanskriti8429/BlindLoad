# Hosts the public demo with invented data only. No match data is copied in.
FROM python:3.13-slim
WORKDIR /srv
RUN pip install --no-cache-dir "numpy>=2.0"
COPY app ./app
COPY web ./web
USER nobody
ENV PORT=8000
EXPOSE 8000
CMD ["python", "app/server.py", "--demo", "--public"]
