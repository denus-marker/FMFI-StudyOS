from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

BRATISLAVA = ZoneInfo("Europe/Bratislava")


def day_bounds(now: datetime, days: int = 1) -> tuple[datetime, datetime]:
    """Local calendar days, not multiples of 24h (DST days have 23/25 hours)."""
    today = now.astimezone(BRATISLAVA).date()
    return (
        datetime.combine(today, time.min, BRATISLAVA).astimezone(UTC),
        datetime.combine(today + timedelta(days=days), time.min, BRATISLAVA).astimezone(UTC),
    )
