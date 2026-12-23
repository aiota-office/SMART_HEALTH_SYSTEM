# Waveshare 10.1" HDMI LCD (B)

Add to `/boot/firmware/config.txt` (follow the Waveshare wiki for your panel revision):

```
hdmi_group=2
hdmi_mode=87
hdmi_cvt 1280 800 60 6 0 0 0
hdmi_drive=1
```

The capacitive touch is USB HID and needs no driver. Hide the cursor with `unclutter -idle 0.5`.
Enable an on-screen keyboard for login fields: `sudo apt install squeekboard` (Wayland) and turn it on in the
Raspberry Pi Control Centre.
