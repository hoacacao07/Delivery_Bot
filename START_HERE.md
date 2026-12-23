# VisionDetect: separate laptop website

Extract once and open Website-Code/README.md. This folder stays on the laptop;
it does not belong on the Pi or ESP32. Install Python 3, then run server.py from
Website-Code (or double-click Start Website.cmd on Windows). Open
http://127.0.0.1:8890 in your browser. No pip/npm installation is needed here.

The separate Pi+ESP32 package supplies robot code and pretrained CV weights.
The website only presents data and sends named checkpoint requests. Follow its
README for SSH forwards, physical Pi connection and an optional website preview.

- Website-Code/CODE_WALKTHROUGH.md: file roles, request flow and editing guide.
- Website-Code/CREDITS.md and LICENSE: source references and existing licence.
- WEBSITE_MANIFEST.json: hashes of all files under Website-Code/.

Select a checkpoint to preview the fastest route and estimated minutes before
dispatch. The solid red highlight shows the active mission's route ahead, even during turns
and temporary stops. It shortens as the robot progresses and clears at
arrival or when cancellation starts. The Pi owns navigation and motion decisions.

No environments, credentials, model weights, firmware or Webots world are included.
Hardware calibration and supervised testing are still needed before real driving.

## Current cumulative release

GPS coordinates and wheel-based navigation precision are displayed separately. Use this website with the matching robot release.
