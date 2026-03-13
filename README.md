# ScheduleSync

A lightweight group availability tool. Participants mark their free slots on a
weekly grid, and the tool finds the time window where the most people are
simultaneously available — without accounts, logins, or third-party services.

---

## Contents

1. [Concept](#concept)
2. [Algorithm](#algorithm)
3. [Versions](#versions)
4. [Setup: Node.js Server](#setup-nodejs-server)
5. [Setup: Google Apps Script](#setup-google-apps-script)
6. [Usage Guide](#usage-guide)
7. [Data Format](#data-format)
8. [Configuration](#configuration)
9. [Credits](#credits)

---

## Concept

Scheduling a group meeting requires knowing when everyone is free. Email threads
and polls lose context. Calendar sharing requires accounts. ScheduleSync solves
this with a single shared name — participants join by typing the schedule name
and their own name, mark their weekly availability by clicking or dragging on a
grid, save, and leave. The heatmap updates live as more people respond.

Each cell in the grid represents one time slot on one day. The color of a cell
reflects the exact percentage of participants who are free at that moment.
The yellow-bordered rectangles show every window of time where the most people
can attend a meeting of the required duration simultaneously.


---

## Algorithm

### Slot-level coloring

For each cell (day, slot index `i`), the tool counts how many participants have
marked that slot as free and divides by the total number of participants:

```
slot_score(day, i) = count_of_users_with_1_at_position_i / total_users
```

This score maps directly to a green color channel — dark for 0%, bright for 100%.
Each cell is colored independently. A single available slot appears green even if
the surrounding slots are all blocked, which encourages participants to extend
their availability to complete a usable window.

### Window scoring

A "window" is a contiguous run of slots that spans the required meeting duration.

```
window_size = floor(meeting_duration / slot_interval)
```

For each possible window start position `w` on each day, the tool counts how many
participants are free for **every single slot** in that window:

```
window_score(day, w) = count_of_users_free_for_all_slots_in_window / total_users
```

A participant is counted only if their availability string has `1` at every
position from `w` to `w + window_size - 1`. Partial availability does not count
toward a window score — this reflects that a meeting cannot be held if even one
participant must leave halfway through.

### Best window detection

After computing all window scores, the tool finds the global maximum across all
days and all positions:

```
global_best = max(window_score(day, w))  for all day, w
```

Every window whose score equals `global_best` (within floating-point tolerance)
is highlighted with a yellow border. This means there may be multiple highlighted
windows on different days or different times on the same day if they tie for the
top score.

Only windows at the global best are highlighted. A window that is "best on
Monday" but not globally best receives no highlight, so the visual emphasis is
unambiguous.

### Border rendering

Highlighted windows are drawn with per-edge borders using a bitmask per cell:

- Bit 1 (top): set for the first slot of the window
- Bit 2 (bottom): set for the last slot of the window
- Bit 4 (left): set for all slots in the window
- Bit 8 (right): set for all slots in the window

When two windows are adjacent or overlapping, the borders accumulate correctly
because the bitmask is OR-ed across windows.

### Live refresh

When a participant toggles a slot, their local availability string is updated
immediately (without a round trip to the server), and the heatmap scores and
border flags are recomputed and repainted in place. The server is only contacted
on Save.


---

## Versions

ScheduleSync comes in two independent flavors that share the same frontend code.

| Feature               | Node.js Server   | Google Apps Script  |
|-----------------------|------------------|---------------------|
| Hosting               | Any server / VPS | Google servers      |
| Data storage          | TSV file         | Google Sheet        |
| Dependencies          | None (stdlib)    | None                |
| Setup time            | ~2 minutes       | ~5 minutes          |
| Cost                  | Server cost only | Free                |
| Data portability      | Direct file      | Sheet export        |

Both versions use the same HTML/CSS/JS frontend. Only the API layer differs.


---

## Setup: Node.js Server

### Requirements

- Node.js v14 or later
- Any system that can run Node.js (Linux, macOS, Windows)

### Files

```
your-folder/
  server.js       The server. All logic and routing.
  index.html      The frontend. Served at /.
  schedules.tsv   Created automatically on first run.
```

### Run locally

```bash
node server.js
```

Open http://localhost:3000 in a browser.

### Run on a custom port

```bash
node server.js 8080
```

### Run as a persistent service (Linux with systemd)

Create `/etc/systemd/system/schedulesync.service`:

```ini
[Unit]
Description=ScheduleSync
After=network.target

[Service]
WorkingDirectory=/path/to/your-folder
ExecStart=/usr/bin/node server.js 3000
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

Then:

```bash
sudo systemctl enable schedulesync
sudo systemctl start schedulesync
```

### Run behind nginx (recommended for production)

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass         http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header   Host $host;
    }
}
```

Add an SSL certificate with Certbot for HTTPS.

### Change the admin password

Open `server.js` and find:

```js
return password === 'admin123';
```

Replace `admin123` with a password of your choice. Restart the server.


---

## Setup: Google Apps Script

### Files

```
Code.gs       Paste into the default Code.gs file in the project.
Index.html    Add as a new HTML file named exactly "Index".
```

### Step-by-step

1. Go to https://script.google.com and sign in.
2. Click **New project**.
3. Delete any existing code in `Code.gs` and paste the contents of `Code.gs`.
4. Click **File > New > HTML file**. Name it `Index` (no extension needed — Apps
   Script adds it automatically). Paste the contents of `Index.html`.
5. Click **Deploy > New deployment**.
6. Select type: **Web app**.
7. Set **Execute as**: Me.
8. Set **Who has access**: Anyone (or Anyone within your organization for internal use).
9. Click **Deploy** and authorize the permissions when prompted.
10. Copy the deployment URL and share it with participants.

### Change the admin password

Open `Code.gs` and find:

```javascript
return password === 'admin123';
```

Replace `admin123` with a password of your choice. Re-deploy (Deploy > Manage
deployments > select the deployment > edit > New version > Deploy).

### Note on the spreadsheet

The script automatically creates a sheet named **Schedules** in the bound
spreadsheet. You can open the spreadsheet at any time to inspect or back up
the raw data. Do not rename the sheet.


---

## Usage Guide

### Admin workflow

1. Open the app URL.
2. Click **Administrator Access** at the bottom of the home screen.
3. Log in with the admin password.
4. Fill in the **New Schedule** form:
   - **Schedule Name**: A short, memorable name. Participants will type this
     exactly to join, so keep it simple (e.g., `team-standup`).
   - **Slot Interval**: The granularity of the grid in minutes. 15 minutes is
     a common choice. Smaller intervals give finer resolution but make the grid
     taller.
   - **Meeting Duration**: How long the meeting needs to be. This controls the
     window size used when computing the best time.
   - **Day Start / Day End**: The earliest and latest times to show on the grid,
     expressed as minutes from midnight. Examples: 480 = 8:00 AM, 1020 = 5:00 PM.
5. Click **Create Schedule**.
6. Share the schedule name and the app URL with participants.
7. Return to **View** on any schedule to see the current matrix and best windows.

### Participant workflow

1. Open the app URL.
2. Type the schedule name exactly as shared by the admin.
3. Type your name (this is your identifier — use the same name each time
   you visit to update your existing response rather than creating a duplicate).
4. Click **Open My Grid**.
5. Click or drag across cells to mark the times when you are free.
   - Blue overlay = you have marked this slot as free.
   - Green background = percentage of all participants who are free at this slot.
   - Yellow border = this slot falls within the best meeting window.
6. Click **Save** when done. You can return and update your response at any time.


---

## Data Format

Both versions store data in the same tabular structure. The Node.js version
writes it to a TSV file; Google Apps Script writes it to a sheet.

### Columns

| Column              | Description                                           |
|---------------------|-------------------------------------------------------|
| `schedule_name`     | The name of the schedule                              |
| `user_name`         | The participant's name (empty for meta rows)          |
| `mon_string`        | Binary availability string for Monday                 |
| `tue_string`        | Binary availability string for Tuesday                |
| `wed_string`        | Binary availability string for Wednesday              |
| `thur_string`       | Binary availability string for Thursday               |
| `fri_string`        | Binary availability string for Friday                 |
| `sat_string`        | Binary availability string for Saturday               |
| `sun_string`        | Binary availability string for Sunday                 |
| `schedule_interval` | Slot interval in minutes                              |
| `schedule_start`    | Day start in minutes from midnight                    |
| `schedule_end`      | Day end in minutes from midnight                      |
| `schedule_duration` | Required meeting duration in minutes                  |

### Availability strings

An availability string is a sequence of `0` and `1` characters with one
character per slot. The length equals:

```
floor((schedule_end - schedule_start) / schedule_interval)
```

A `1` at position `i` means the participant is free at:

```
schedule_start + i * schedule_interval   minutes from midnight
```

### Meta rows

Each schedule has one row with an empty `user_name`. This row stores the
schedule definition (interval, start, end, duration) and is written when the
admin creates the schedule. All participant rows for the same schedule repeat
these values for redundancy and self-containment.

### Example

A schedule named `standup` with a 15-minute interval from 9:00 AM (540) to
10:00 AM (600) has 4 slots per day. A participant free for the first and third
slots on Monday would have:

```
mon_string = 1010
```


---

## Configuration

| Setting          | Location                    | Default    |
|------------------|-----------------------------|------------|
| Admin password   | `server.js` or `Code.gs`    | `admin123` |
| Server port      | `node server.js <port>`     | `3000`     |
| TSV file path    | `server.js` top of file     | `./schedules.tsv` |
| Sheet name       | `Code.gs` top of file       | `Schedules` |

There is no configuration file. All settings are constants at the top of the
respective backend file.


---

## Credits

Coded and developed by **Aayat Mahnoor (Mitali)**.