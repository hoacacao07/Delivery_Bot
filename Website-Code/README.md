# VisionDetect website

[Team styling guide](STYLE_GUIDE.md) covers colors, layout, maps, the camera viewer and preview instructions.

Run this folder on your laptop. It hosts the map, delivery controls, and camera
viewer. The separately installed Raspberry Pi program supplies camera and robot
data. The ESP32 handles the sensors and wheel motors.

## 1. Open the site on your laptop

1. Extract the website archive and open the **Website-Code** folder.
2. Install Python 3. The website uses only the Python standard library.
3. On Windows, double-click **Start Website.cmd**, or open a terminal in this
   folder and run the command below. Use Python 3 on macOS or Linux.

       py -3 server.py

4. Leave that terminal open. In your browser, open <http://127.0.0.1:8890>.
   Stop the server with **Ctrl+C** in its terminal. Reload an existing browser
   tab after updating the files.

To see the map without a robot, add **--preview** to the command. You can
select checkpoints and explore the layout while delivery controls stay disabled.


## Using a phone hotspot and a laptop on different Wi-Fi networks

The phone must travel within range of the Pi. For separate networks, set up an
authenticated private connection on the Pi and laptop first. One option is the
[Tailscale quickstart](https://tailscale.com/docs/how-to/quickstart).
Enable [SSH on the Pi](https://www.raspberrypi.com/documentation/computers/remote-access.html).
Verify the Pi host fingerprint with the team and confirm that a normal SSH login
works over the private address. Use a key and agent for automatic reconnect.
Never expose camera or robot ports on the public internet.

Run the following in a laptop terminal from Website-Code, replacing the address.

    py -3 connect_pi.py USER@PI_PRIVATE_ADDRESS

Leave this window open alongside Start Website.cmd. This helper replaces the
manual tunnel commands below. Use only one tunnel. It uses the default ports and
[OpenSSH](https://man.openbsd.org/ssh_config) with verified host keys.
It does not start the controller. The website holds no SSH credentials.
A link loss may pause a trip and a restored heartbeat can allow motion again.
Keep an operator near the hardware stop. Test the entire route before guests use it.

In surveyed mode the robot icon follows the Pi's wheel and gyro estimate.
The GPS card shows approximate receiver coordinates independently. When a
position is unreliable, a fresh GPS marker is for display only. Recheck the
remaining margin before every trip. A network reconnect cannot restore accuracy.

## 2. View the Pi camera

1. Follow **Pi-Robot-Code/README.md** to check the included CV model,
   set up Python, and run **bash pi/start_cv.sh** on the Pi.
2. Open a second terminal on the laptop. Replace the username and address with
   those of your Pi, then keep this SSH tunnel open.

       ssh -N -L 8879:127.0.0.1:8879 YOUR_PI_USERNAME@PI_ADDRESS

3. Open <http://127.0.0.1:8890/cv>. The Pi runs detection and supplies the camera
   frames and labels. The laptop displays them.

If port 8890 is in use, close the old website instance or add **--port 8892**
and open that port in your browser. If the camera is disconnected, check the
Pi camera program and SSH tunnel. Stop the CV-only program before starting
the integrated robot process, since both use the Pi camera.

## 3. Connect to the integrated robot

1. Use the matching Pi and ESP32 update. Set up the serial ports and follow
   **Pi-Robot-Code/docs/DELIVERY_APP.md**.
2. Run **bash pi/start_delivery.sh** on the Pi for a motor-disabled check.
3. Replace the CV-only tunnel with the following tunnel for both data ports.

       ssh -N -L 8891:127.0.0.1:8891 -L 8879:127.0.0.1:8879 YOUR_PI_USERNAME@PI_ADDRESS

4. Open or reload <http://127.0.0.1:8890>. A dry run allows route previews
   with a reliable position but keeps **Send robot** disabled. Complete the
   Pi guide's calibration and readiness checks before enabling motors.
5. In a supervised drive session, select a checkpoint, check the route and
   ETA, then click **Send robot**. A failed preview blocks dispatch. If the
   session expires, check the robot in person before restarting the controller.

Click **Cancel delivery** once to stop a delivery. The same button counts down
from ten seconds and resumes the original delivery if clicked in time. When
the countdown ends, the robot routes to the nearest checkpoint along the approved paths. A new
checkpoint request can redirect it on the way back. Keep the website open so
the robot continues to receive its app heartbeat. The heartbeat depends on a
fresh status update successfully displayed on the page. A connection can
recover and allow an existing mission to resume. A network interruption is
not a way to cancel a delivery. Keep the physical stop accessible.

## Map and design

- Under **Mission control**, switch between **Map view** and **Camera view**.
  Camera view enlarges the live feed and keeps the interactive map to its right
  on wide screens. On narrow screens the map sits below the feed.

- The Expo map uses bundled Leaflet and OpenStreetMap. **Local campus** works
  without internet tiles. Use **Street map**, **Fit Expo area**, or **Follow robot**
  to move around the map.
- Choose a checkpoint to see the fastest planned route as a dashed red line
  and an estimated travel time in minutes. Select **Send robot** to confirm.
  The estimate includes expected driving and turns. Stops can extend it.
- The solid red line shows the route ahead once the robot accepts a delivery. It
  stays visible during turns and temporary stops, shortens as the robot moves,
  and clears at arrival or when cancellation starts. A planned return to a
  checkpoint gets its own red line.
  **Est. Arrival** is based on recent driving speed.
- The ten stop markers and path overlay are in **assets/map-display.json**.
  Survey the physical route and keep the physical and displayed geometry aligned.
  The robot marker uses the same projection as the route. The GNSS panel
  separately shows raw GPS coordinates. A faded marker is the last reliable
  position. The local campus overlay is an approximate alignment.
- Edit shared colors and fonts in **assets/theme.css**,
  and dashboard layout in **assets/index.html**.
  See [the code walkthrough](CODE_WALKTHROUGH.md) and [source credits](CREDITS.md).

## GPS display without driving

Keep motor power disconnected. Stop other Pi programs using the GPS receiver or robot API.
On the Pi, install pyserial, synchronize the clock and set usb_gps.at_port in
Pi-Robot-Code/config/delivery_hardware.json to the VK-162's stable USB serial path.
Use a different device from the ESP32. From Pi-Robot-Code run `python3 track_gps.py`.
On the laptop, replace USER and PI with your login and Pi address and keep
`ssh -N -L 8891:127.0.0.1:8891 USER@PI` open. In another terminal run
`py -3 server.py` from Website-Code and open http://127.0.0.1:8890.

The approximate marker requires a fresh fix in the campus map area. This mode
rejects orders and has no camera feed. Stop the tracker with Ctrl+C before
starting delivery. The normal driving checks still require a surveyed route,
verified heading and positioning accurate enough to stay on the path.
