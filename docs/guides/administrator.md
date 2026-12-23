# Administrator guide

## First start

1. Create the administrator: `python -m app.cli create-admin admin "Lab Admin"` (see deployment guide).
2. Sign in, open **Administration → Institutions and courses**, create courses and batches.
3. **Administration → Users → Add user** for faculty, technicians and students. Put students in a batch.

## Roles

| Role | Can |
|---|---|
| System administrator | everything, all institutions |
| Institution administrator | users, courses, devices, calibration, content and audit within the institution |
| Faculty | assign experiments, create quizzes, review and grade, calibration |
| Lab technician | devices, serial/MQTT acquisition, calibration |
| Student | record sessions, learning activities |
| Read-only demo | view only |

Roles are enforced by the server. Disabling a user or changing their password signs them out everywhere.

## Devices

Register every node before it sends data (**IoT Devices → Register device**); unregistered data is rejected
and counted. Map sensors to devices. Create a Mosquitto account per device (username = device id).

## Data and privacy

- Retention: `AIOTA_MAX_RECORDING_SECONDS`, `AIOTA_MAX_STORAGE_MB`. Delete sessions from Recording and Playback.
- Backups: nightly timer; test a restore each term.
- Audit log: **Administration → Audit log**.
- External AI: configure in `.env`; users must opt in under Settings.

## Leaderboard

Off by default; **Administration → System**. It only ever shows a student's own batch.
