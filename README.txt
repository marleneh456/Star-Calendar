STAR CALENDAR
=============
Extract the ZIP, then open index.html in Chrome, Edge, Firefox or Safari.
The calendar starts at the current month. Use the month and year controls
to view 2026, 2027, or another year. Click a date or its + button to add
text, notes, time, color, or multiple images. Click an event to edit/delete it.
Images are resized to a maximum of 1200px for storage and displayed as
thumbnails inside date cells. Animated images are stored as still images.
Events are saved in your browser's IndexedDB storage on this device.
Use Backup to download a JSON copy and Restore to merge a backup.
Clearing browser data can remove your events. Back up regularly.
You can copy backup JSON between devices, but no automatic device sync.
On narrow screens scroll the calendar horizontally.
Print opens your browser's print dialog; choose Save as PDF if desired.
For GitHub Pages, upload all files (including the assets folder) at the
root of your published folder. No dependencies or internet required.

STICKERS
Click Add sticker, click any calendar square, and choose an image.
You can select several files or drag image files from your computer
onto a date square. Drag a sticker to place it anywhere inside the
square or to move it to another date. Click/tap the sticker to select
it; drag the bottom-right handle to resize, or click × to delete.
Arrow keys move a selected sticker, and +/− resize it.
Sticker positions and sizes are stored in the browser and included
when making a backup. Transparent PNGs work particularly well.

ROTATION
Select any sticker. Drag the ↻ handle around the sticker's center to
rotate it freely through 360 degrees, or click/tap it to turn 45 degrees.
Press R (or Shift+R for the opposite direction) while a sticker is focused.
Rotation is saved, printed, and included in backups. Previous stickers
without an angle start at 0 degrees.

ROTATION NUMBER
Select a sticker to see its current angle (0°–359°) beside the ↻
rotation control. The number changes live as you drag, and the saved
angle is also shown in the status message after rotating.

LARGER DATE BOXES
The calendar now uses wider and substantially taller date boxes and
larger event-photo previews. New stickers start at a larger size;
current stickers retain their saved relative sizes and positions.
Scroll horizontally on smaller screens and vertically to view more weeks.
Printing still uses the original compact landscape calendar layout.

EVENT REMINDERS
1. Add or edit a timed event. Set its date and local time.
2. Select Remind me: at the event time, 5/15/30 minutes, 1/2 hours,
   1 day, or custom minutes (up to 7 days). Select No reminder to turn
   it off. New timed events default to 30 minutes before.
3. Save the event and keep this website open. When a reminder is due,
   a card appears with Snooze 5 min and Dismiss buttons.
4. Open Reminders in the toolbar. Enable desktop notifications if the
   browser supports them, and optionally turn on or test the alarm sound.
   Send test reminder shows an example alert immediately.
The app checks every 5 seconds and on return to the active tab. Snooze
and dismissal are stored locally when browser storage is available.
Reminder preferences on events are included in your JSON backups.
The website is offline-capable; it cannot notify when fully closed.
Browser notification permissions, audio autoplay rules, background tab
throttling and sleeping devices can prevent or delay desktop notices.
HTTPS hosting (e.g., GitHub Pages) is recommended for desktop notices.
On-screen alerts remain available when desktop notifications are blocked.

WINDOWS 11 BACKGROUND REMINDERS
Read Windows-Reminders/START-HERE.txt. Start the included companion,
connect or download the Windows reminder schedule from the Reminders
menu, and select that file in the companion. The companion can run
when the browser is closed and can optionally start with Windows.
The computer must be awake and the user logged in. Keep the schedule
synced after edits; a disconnected companion uses the last schedule.

GOOGLE CALENDAR SYNC
See GOOGLE-CALENDAR-SETUP.txt for the one-time Google Cloud OAuth setup.
Use the same deployed HTTPS site, OAuth web client ID and Google account
on laptop and phone. Text events and reminders sync to a dedicated Google
calendar. Images and stickers are shared only through Device Sync, not Google. Google handles phone reminders
after sync, even when the Star Calendar site is closed. Access must be
reauthorized when the short-lived browser token expires. The Windows
companion and offline local calendar remain included.

EVENT CATEGORIES AND TIMING
The start time is the actual event time. A reminder is computed
separately, e.g. 4 PM minus 10 minutes = 3:50 PM. Choose a duration if
needed, or leave it unspecified. Sync first tries an unspecified end at
the start time, then a same-minute compatibility end if required. Google
may still display a time range or require the old one-minute slot.
Previously synced start-only placeholders are upgraded on sync.
Preview these values in the editor before saving. Real durations stay intact.

Choose Personal event, Schedule, Birthday, Appointment, Meeting, Task, or
Other event. All categories are editable and sync between Star Calendar
devices through the dedicated Google calendar. They are regular Google
Calendar events, not native Google Tasks or Google's Birthdays calendar.
Birthdays are date-only by default when no time is entered and are not
automatically recurring. To get a reminder for any category, set a start
time. Star Calendar shows a single time unless you choose a duration.
Google controls how its own app formats timed events. A date-only event
will have no clock time in either calendar. Update the website on both
devices before editing categories.

ALL-DAY EVENTS
Use the All-day event checkbox and the All-day notification controls.
See ALL-DAY-NOTIFICATIONS.txt for the Google default, custom timing,
and manual same-day phone reminder options. No extra API/server needed.

SAME-DAY PHONE REMINDER TIME
Use Keep specific time (set in Google Calendar) for individual all-day
events. Your selected time stays saved after Google sync. Set the matching
phone notification in the Google event editor after saving and syncing.
Use calendar-wide Google default only if all inheriting events should
follow the same calendar-wide rule. See ALL-DAY-NOTIFICATIONS.txt.

DEVICE SYNCHRONIZATION AND STORAGE MANAGER
Use DEVICE-SYNC-SETUP.txt for private GitHub repository and token setup.
Full calendar data, including photos and stickers, is now transferable to
the same website on laptop and phone using Device Sync. This is separate
from Google Calendar sync and the Windows reminder companion. Back up
both devices before any explicit replacement. No token is included.

SUNDAY START
Calendar weeks now start on Sunday and end on Saturday. Week 1 is the Sunday-start week containing January 1. Existing event dates, images, stickers and sync data are unchanged.

HORIZONTAL SCROLLING
When the calendar is wider than the screen, a purple horizontal scrollbar
is available at the bottom of the window even halfway down the month.
Drag it with a mouse or finger, click either arrow, or press the keyboard
Left / Right arrow keys. Touch swiping the calendar itself still works.
Arrow keys inside event inputs and selected stickers keep their existing
editing controls. Printing and wide-screen calendar layout are unchanged.
