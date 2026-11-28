#!/bin/sh
wget -q --spider http://localhost:8088/health || exit 1
