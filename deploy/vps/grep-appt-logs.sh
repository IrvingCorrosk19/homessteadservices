#!/bin/sh
docker logs homestead_web --since 5m 2>&1 | grep -E "AppointmentTelegram|AppointmentUpdated|TelegramApiFailed" | tail -40
