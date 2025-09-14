#!/bin/sh
# --- Poxyo Automated Installer (v6.2 - Fastest Minimal Alpine/Jackett Edition) ---
set -e

echo "--- Installing Poxyo (Fastest Method) on Alpine Linux ---"

# --- User Input ---
read -p "Enter your Jackett URL (e.g., http://127.0.0.1:9117): " JACKETT_URL
read -p "Enter your Jackett API Key: " JACKETT_API_KEY
if [ -z "$JACKETT_URL" ] || [ -z "$JACKETT_API_KEY" ]; then
    echo "❌ FATAL: Jackett URL and API Key are required. Aborting."
    exit 1
fi

# --- Configuration ---
echo "Creating config.json..."
cat << EOF > config.json
{ "JACKETT_URL": "${JACKETT_URL}", "JACKETT_API_KEY": "${JACKETT_API_KEY}" }
EOF

# --- Dependencies ---
echo "Installing all necessary dependencies in one step..."
apk update
# nodejs-lts & npm for the runtime, build-base & python3 for peerflix compilation, cloudflared for tunnels.
apk add --no-cache nodejs-lts npm build-base python3 cloudflared

# --- Application Setup ---
echo "Installing Node.js packages for the project..."
npm install --no-fund --no-audit --prefer-offline

echo "Making start script executable..."
chmod +x start.sh

# --- Cleanup ---
echo "Running safe cleanup..."
npm cache clean --force

echo ""
echo "✅ --- Fastest Minimal Installation Complete! --- ✅"
echo "To start the server, run: ./start.sh"
echo ""
