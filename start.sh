#!/bin/sh
# --- Poxyo Service Starter (v2.0 - Robust Tunneling) ---

# --- Cleanup Function ---
cleanup() {
    echo -e "\n🛑 Shutting down all services..."
    # Kills all child processes of this script
    pkill -P $$
    # Clean up temporary files and folders
    rm -rf ~/Poxyo/temp_downloads
    rm -f /tmp/addon_tunnel.log /tmp/video_tunnel.log
    echo "Cleanup complete."
    exit 0
}
trap cleanup INT # Trigger cleanup on Ctrl+C

# --- Initialization ---
echo "🚀 Starting all Poxyo services..."
cd "$(dirname "$0")"
mkdir -p ~/Poxyo/temp_downloads

# --- Start Tunnels in Background ---
echo "Starting Cloudflare tunnels..."
cloudflared tunnel --url http://localhost:7000 > /tmp/addon_tunnel.log 2>&1 &
cloudflared tunnel --url http://localhost:8888 > /tmp/video_tunnel.log 2>&1 &

# --- Wait for Tunnels to be Ready ---
echo "Waiting for tunnels to establish connections..."
while ! grep -q 'https://[a-z0-9-]*\.trycloudflare\.com' /tmp/addon_tunnel.log; do sleep 1; done
while ! grep -q 'https://[a-z0-9-]*\.trycloudflare\.com' /tmp/video_tunnel.log; do sleep 1; done

# --- Get Tunnel URLs ---
ADDON_URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' /tmp/addon_tunnel.log | head -n 1)
VIDEO_URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' /tmp/video_tunnel.log | head -n 1)

if [ -z "$ADDON_URL" ] || [ -z "$VIDEO_URL" ]; then
    echo "❌ FATAL: Failed to create tunnels. Check /tmp/addon_tunnel.log for errors."
    cleanup
    exit 1
fi

# --- Export URLs and Start Servers ---
export PUBLIC_ADDON_URL=$ADDON_URL
export PUBLIC_VIDEO_URL=$VIDEO_URL

echo "Starting backend server..."
node server.js &

echo "Starting addon server..."
node addon.js
# The addon.js will now run in the foreground, keeping the script alive.
# Pressing Ctrl+C will trigger the cleanup function.
