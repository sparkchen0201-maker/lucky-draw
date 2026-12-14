#!/bin/sh
# Render build: writes public/config.js from environment variables (not kept in git).
set -e
: "${SUPABASE_URL:?SUPABASE_URL is required}"
: "${SUPABASE_KEY:?SUPABASE_KEY is required}"
printf 'window.LD_CFG={url:%s,key:%s};\n' "\"$SUPABASE_URL\"" "\"$SUPABASE_KEY\"" > public/config.js
echo "config.js written"
