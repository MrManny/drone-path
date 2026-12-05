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

  Scenario: Exporting an archive writes a standalone HTML map of indexed flights
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
      | alpine-ridge.mp4   | Alpine Ridge     |
    When I run the archive command "export-map flights.html --offline"
    Then the exported HTML map "flights.html" shows 2 flights

  Scenario: Exporting shot segments writes DaVinci Resolve CSV markers
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
    When I run the archive command "export-markers markers.csv"
    Then the exported marker file "markers.csv" lists these markers:
      | recording          | marker       |
      | harbor-morning.mp4 | smooth-glide |
