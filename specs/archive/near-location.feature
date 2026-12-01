Feature: Find archived recordings near a location
  To locate footage filmed around a place of interest
  Drone Path searches an indexed archive for recordings whose flight paths passed nearby.

  Scenario: Recordings passing near a location are listed closest first
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
      | jetty-run.mp4      | South Jetty      |
      | alpine-ridge.mp4   | Alpine Ridge     |
    When I search the archive within 150 meters of "Lakeside Pier"
    Then the matching recordings are:
      | recording          |
      | harbor-morning.mp4 |
      | jetty-run.mp4      |

  Scenario: Offline recordings passing near a location remain searchable
    Given an archive containing these indexed recordings:
      | recording        | route       | availability |
      | offline-pass.mp4 | South Jetty | offline      |
    When I search the archive within 150 meters of "Lakeside Pier"
    Then the matching recordings are:
      | recording        |
      | offline-pass.mp4 |

  Scenario: Searching far from every flight path returns no recordings
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
      | alpine-ridge.mp4   | Alpine Ridge     |
    When I search the archive within 150 meters of "Open Water"
    Then no recordings match the search
