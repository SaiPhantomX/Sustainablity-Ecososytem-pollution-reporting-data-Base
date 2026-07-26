# Air Quality Readings — Data Dictionary

## Overview
Each record in `sample_readings.json` represents one air-quality measurement taken by a field sensor node deployed in a specific locality. Readings are collected from IoT devices mounted at street level and transmitted to the central system.

---

## Field Definitions

| Field | Type | Required | Valid Values / Format | Description |
|---|---|---|---|---|
| `reading_id` | string | Yes | `RD-NNN` (3-digit zero-padded) | Unique identifier for this reading. Generated server-side; clients must not supply it on POST. |
| `locality` | string | Yes* | Non-empty string, max 100 characters | Named neighbourhood or administrative zone where the sensor is deployed (e.g. `"Velachery"`, `"T.Nagar"`). *Edge case: RD-029 has an empty string — device is orphaned from any locality. |
| `pm_value` | number \| null | No | Float in range **0.0 – 500.0** µg/m³, or `null` | PM2.5 concentration in micrograms per cubic metre, measured by the optical particle counter. A value of `null` means the sensor experienced a dropout (hardware fault, obstruction, or power cycle). Must never exceed 500 (sensor saturation). |
| `level` | enum | Yes | See table below | Human-readable AQI category derived from `pm_value` using the US EPA breakpoints. Stored explicitly so the record remains meaningful even if `pm_value` is null. |
| `recorded_at` | string | Yes | ISO 8601 with timezone offset, e.g. `2026-07-19T06:15:00+05:30` | Timestamp at which the sensor captured this reading. Must not be in the future. |
| `device_id` | string | Yes | Pattern `DEV-\d{3}`, e.g. `DEV-001` | Identifier of the physical sensor node that produced this reading. Maps to a hardware manifest (serial number, calibration date, firmware version). |

---

## `level` Enum Values

| Value | PM2.5 Range (µg/m³) | Meaning |
|---|---|---|
| `"Good"` | 0 – 50 | Air quality is satisfactory; poses little or no risk. |
| `"Moderate"` | 51 – 100 | Acceptable; some pollutants may be a concern for a small number of unusually sensitive people. |
| `"Unhealthy for SG"` | 101 – 150 | Members of sensitive groups may experience health effects; the general public is not likely to be affected. |
| `"Unhealthy"` | 151 – 200 | Everyone may begin to experience health effects; sensitive groups may experience more serious effects. |
| `"Very Unhealthy"` | 201 – 300 | Health alert: everyone may experience more serious health effects. |
| `"Hazardous"` | 301 – 500 | Health warnings of emergency conditions; the entire population is more likely to be affected. |

---

## Deliberate Awkward Cases

| Reading ID | Anomaly Type | What It Tests |
|---|---|---|
| **RD-022** | `pm_value: null` | Sensor dropout. API must store and return `null` without coercing to `0`. Dashboard must show "No data" rather than plotting a zero. |
| **RD-001 / RD-012** | `"Velachery"` vs `"Velacherry"` | Locality name typo twin. Filter endpoint returns different rows for each spelling. Health department must be alerted to deduplication. |
| **RD-029** | `locality: ""` (empty string) | Orphan device. Device `DEV-009` is transmitting but not registered to any locality. UI must flag it rather than crashing or silently ignoring. |
| **RD-034** | `pm_value: 0` | Boundary — lowest valid value. Sensor may read zero during calibration or in very clean air. Must not be rejected as falsy. |
| **RD-035** | `pm_value: 500` | Boundary — highest valid value (sensor saturation). Must be stored and displayed; any value > 500 is invalid. |

---

## Notes on Timestamps
- All timestamps are in IST (UTC+05:30).
- Readings span **7 days** (2026-07-19 to 2026-07-25) to simulate a realistic week of monitoring.
- No reading has a future timestamp (validated server-side).
