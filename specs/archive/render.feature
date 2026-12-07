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
