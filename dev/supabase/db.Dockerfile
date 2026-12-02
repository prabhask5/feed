# Stock Postgres plus wal2json, the logical-decoding plugin Supabase Realtime reads changes
# with, and pgvector, which meaning (spec 14) keeps its embeddings in.
FROM postgres:15-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-15-wal2json postgresql-15-pgvector \
 && rm -rf /var/lib/apt/lists/*
