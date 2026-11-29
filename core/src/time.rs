//! Times. The database keeps instants as milliseconds since 1970 in UTC and wall-clock times as milliseconds since
//! 1970 read as if they were UTC (so that they order and divide into days without a zone); the UI gets RFC 3339 and
//! ISO dates. Where a time comes without a zone, the PC's zone stands in.

use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Local, LocalResult, NaiveDate, NaiveDateTime, Offset, SecondsFormat, TimeZone, Utc};

pub(crate) const DAY_MS: i64 = 86_400_000;

pub(crate) fn now_ms() -> i64 {
    system_time_ms(SystemTime::now())
}

pub(crate) fn system_time_ms(time: SystemTime) -> i64 {
    match time.duration_since(UNIX_EPOCH) {
        Ok(after) => i64::try_from(after.as_millis()).unwrap_or(i64::MAX),
        Err(before) => -i64::try_from(before.duration().as_millis()).unwrap_or(i64::MAX),
    }
}

/// `2026-11-28T15:42:07Z`.
pub(crate) fn rfc3339(ms: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(ms)
        .unwrap_or_default()
        .to_rfc3339_opts(SecondsFormat::Secs, true)
}

/// A wall-clock time as milliseconds since 1970, read as if it were UTC.
pub(crate) fn wall_clock_ms(wall_clock: NaiveDateTime) -> i64 {
    wall_clock.and_utc().timestamp_millis()
}

pub(crate) fn wall_clock_from_ms(ms: i64) -> NaiveDateTime {
    DateTime::<Utc>::from_timestamp_millis(ms)
        .unwrap_or_default()
        .naive_utc()
}

/// The PC's wall clock at an instant.
pub(crate) fn local_wall_clock(utc_ms: i64) -> NaiveDateTime {
    match Local.timestamp_millis_opt(utc_ms) {
        LocalResult::Single(time) | LocalResult::Ambiguous(time, _) => time.naive_local(),
        LocalResult::None => wall_clock_from_ms(utc_ms),
    }
}

/// The instant of a wall-clock time in the PC's zone: the earlier one when the clock was set back, and for a time the
/// clock skipped when it was set forward, the time an hour later.
pub(crate) fn instant_of_local(wall_clock: NaiveDateTime) -> i64 {
    match Local.from_local_datetime(&wall_clock) {
        LocalResult::Single(time) | LocalResult::Ambiguous(time, _) => time.timestamp_millis(),
        LocalResult::None => match Local.from_local_datetime(&(wall_clock + chrono::Duration::hours(1))) {
            LocalResult::Single(time) | LocalResult::Ambiguous(time, _) => time.timestamp_millis() - 3_600_000,
            LocalResult::None => wall_clock_ms(wall_clock),
        },
    }
}

/// The day of a wall-clock value, counted from 1970-01-01.
pub(crate) fn day_number(wall_clock_ms: i64) -> i64 {
    wall_clock_ms.div_euclid(DAY_MS)
}

/// The minute of the day of a wall-clock value, 0 to 1439.
pub(crate) fn minute_of_day(wall_clock_ms: i64) -> u16 {
    u16::try_from(wall_clock_ms.rem_euclid(DAY_MS) / 60_000).unwrap_or(0)
}

/// `2026-11-28` for a day counted from 1970-01-01.
pub(crate) fn day_text(day_number: i64) -> String {
    let epoch = NaiveDate::from_ymd_opt(1970, 1, 1).unwrap_or_default();
    epoch
        .checked_add_signed(chrono::Duration::days(day_number))
        .unwrap_or(epoch)
        .format("%Y-%m-%d")
        .to_string()
}

/// Turns many instants, in order, into the PC's wall clock, looking the zone's offset up once a quarter of an hour
/// (when zones change their offset, they do so on a quarter hour).
pub(crate) struct LocalClock {
    block: i64,
    offset_ms: i64,
}

impl LocalClock {
    pub(crate) fn new() -> LocalClock {
        LocalClock {
            block: i64::MIN,
            offset_ms: 0,
        }
    }

    pub(crate) fn wall_clock_ms(&mut self, utc_ms: i64) -> i64 {
        let block = utc_ms.div_euclid(900_000);
        if block != self.block {
            self.block = block;
            self.offset_ms = match Local.timestamp_millis_opt(utc_ms) {
                LocalResult::Single(time) | LocalResult::Ambiguous(time, _) => {
                    i64::from(time.offset().fix().local_minus_utc()) * 1000
                }
                LocalResult::None => 0,
            };
        }
        utc_ms + self.offset_ms
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_rfc_3339_in_utc() {
        assert_eq!(rfc3339(0), "1970-01-01T00:00:00Z");
        assert_eq!(rfc3339(1_795_448_527_000), "2026-11-23T15:42:07Z");
    }

    #[test]
    fn divides_wall_clock_values_into_days_and_minutes() {
        let wall_clock = NaiveDate::from_ymd_opt(2026, 11, 28)
            .unwrap()
            .and_hms_opt(16, 42, 7)
            .unwrap();
        let ms = wall_clock_ms(wall_clock);
        assert_eq!(day_text(day_number(ms)), "2026-11-28");
        assert_eq!(minute_of_day(ms), 16 * 60 + 42);
        assert_eq!(wall_clock_from_ms(ms), wall_clock);
        let before_1970 = NaiveDate::from_ymd_opt(1969, 12, 31)
            .unwrap()
            .and_hms_opt(23, 59, 0)
            .unwrap();
        assert_eq!(day_text(day_number(wall_clock_ms(before_1970))), "1969-12-31");
        assert_eq!(minute_of_day(wall_clock_ms(before_1970)), 1439);
    }

    #[test]
    fn the_local_clock_agrees_with_chrono() {
        let mut clock = LocalClock::new();
        // Around the switches to and from summer time in Europe too.
        for utc_ms in [0, 1_795_448_527_000, 1_711_846_800_000, 1_729_990_800_000] {
            assert_eq!(
                wall_clock_from_ms(clock.wall_clock_ms(utc_ms)),
                local_wall_clock(utc_ms)
            );
        }
        for utc_ms in [0, 1_795_448_527_000] {
            assert_eq!(instant_of_local(local_wall_clock(utc_ms)), utc_ms);
        }
    }
}
