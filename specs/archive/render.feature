Feature: Render a flight-path map video from the CLI
  To overlay a flight path on video edits and inspect the track in mapping tools
  Drone Path renders a map video from a recording's telemetry and exports its flight track.

  Scenario: Render a flight map video and export its GPX track
    Given a short recording "flight.mp4" with a CAM meta track along "Harbor Promenade"
    When I run the render command '"flight.mp4" --track-out flight.gpx'
    Then the command succeeds
    And nothing is written to standard output
    And a playable map video "flight_map.mp4" is written matching "flight.mp4"
    And the GPX track file "flight.gpx" follows "Harbor Promenade"

  Scenario: Scale HUD telemetry readout chips independently of other map chrome
    Given a short recording "flight.mp4" with a CAM meta track along "Harbor Promenade"
    When I run the render command '"flight.mp4" --hud heading,alt,speed --out-suffix _default'
    Then the command succeeds
    When I run the render command '"flight.mp4" --hud heading,alt,speed --hud-scale 1.5 --out-suffix _scaled'
    Then the command succeeds
    And nothing is written to standard output
    And the HUD readout chips in "flight_scaled.mp4" are scaled larger than in "flight_default.mp4"
    And the scale bar and attribution in "flight_scaled.mp4" match "flight_default.mp4"

  Scenario: Dark trail color switches HUD readout chips to a bright background
    Given a short recording "flight.mp4" with a CAM meta track along "Harbor Promenade"
    When I run the render command '"flight.mp4" --hud heading,alt,speed --trail-color #1a237e'
    Then the command succeeds
    And nothing is written to standard output
    And the HUD readout chips in "flight_map.mp4" use a bright background with dark foreground text
