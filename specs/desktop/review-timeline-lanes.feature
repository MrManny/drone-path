Feature: Inspect flight data on the Review timeline

  Scenario: Read flight data and jump to a labeled shot
    Given a watched folder with an indexed recording "ridge-pass.mp4" and a saved sharpness run
    And I launch Drone Path Desktop
    When I open "ridge-pass.mp4" from the flight sidepane
    Then the main pane shows the player for "ridge-pass.mp4"
    And the Review timeline shows lanes labeled "Shot segments", "Altitude", "Speed", and "Sharpness"
    When I hover over the Review timeline at 7.7 seconds
    Then the Review timeline tooltip shows:
      | item          | value        |
      | time          | 0:07.7       |
      | Altitude      | 31.5 m       |
      | Speed         | 8.3 m/s      |
      | Sharpness     | 75           |
      | Shot segments | Smooth glide |
    When I click the "Smooth glide" band on the Review timeline
    Then the Review playhead is positioned near 5 second

  Scenario: Hide missing data on an indexed recording
    Given a watched folder with an indexed recording "gps-pass.mp4" with GPS but no altitude telemetry or saved sharpness run
    And I launch Drone Path Desktop
    When I open "gps-pass.mp4" from the flight sidepane
    Then the main pane shows the player for "gps-pass.mp4"
    And the Review timeline shows a lane labeled "Speed"
    And the Review timeline does not show a lane labeled "Altitude"
    And the Review timeline does not show a lane labeled "Sharpness"

  Scenario: Do not show sharpness on an unindexed recording
    Given Drone Path Desktop has no watched folders configured
    And "standalone.mp4" is outside the watched folder
    And I launch Drone Path Desktop
    When I open "standalone.mp4" using "File → Open…"
    Then the main pane shows the player for "standalone.mp4"
    And the Review timeline does not show a lane labeled "Sharpness"
