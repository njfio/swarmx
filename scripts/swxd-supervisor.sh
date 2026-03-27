#!/bin/bash
# Supervisor for swxd — auto-restarts on crash
MAX_RESTARTS=10
RESTART_DELAY=5
restart_count=0

while [ $restart_count -lt $MAX_RESTARTS ]; do
    echo "[supervisor] Starting swxd (attempt $((restart_count + 1))/$MAX_RESTARTS)..."
    "$@"
    exit_code=$?

    if [ $exit_code -eq 0 ]; then
        echo "[supervisor] swxd exited cleanly."
        break
    fi

    restart_count=$((restart_count + 1))
    echo "[supervisor] swxd exited with code $exit_code. Restarting in ${RESTART_DELAY}s... ($restart_count/$MAX_RESTARTS)"
    sleep $RESTART_DELAY
done

if [ $restart_count -ge $MAX_RESTARTS ]; then
    echo "[supervisor] Max restarts ($MAX_RESTARTS) reached. Giving up."
    exit 1
fi
