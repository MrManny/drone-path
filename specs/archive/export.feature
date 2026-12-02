Feature: Export archived flight tracks
  To share or inspect indexed flights outside Drone Path
  Drone Path exports matching archive recordings as flight track files.

  Scenario: Exporting an archive writes a GeoJSON track file for indexed flights
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
      | alpine-ridge.mp4   | Alpine Ridge     |
    When I export the archive tracks to "flights.geojson"
    Then the exported GeoJSON track file "flights.geojson" contains 2 flight features
