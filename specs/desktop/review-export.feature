Feature: Export map video and telemetry from the Review player

  Background:
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane

  Scenario: Render a map video from the open player using Map Studio
    When I choose "Export map video…" from the File menu
    Then Map Studio is open in the Player
    When I render the map video from Map Studio
    Then "harbor-pass_map.mp4" contains the playable map video for "harbor-pass.mp4"
    And the main pane shows the player for "harbor-pass.mp4"

  Scenario: Export telemetry from the open player
    When I choose "Export telemetry…" from the File menu
    And I start the export and save it as "review-track.gpx"
    Then "review-track.gpx" contains the GPX track for "harbor-pass.mp4"
    And the main pane shows the player for "harbor-pass.mp4"

  Scenario: A failed telemetry export can be retried from its dialog
    Given the export folder contains a file named "blocked"
    When I choose "Export telemetry…" from the File menu
    And I start the export and save it as "blocked/review-track.gpx"
    Then the "Export telemetry" dialog offers "Try again"
    When I choose "Try again" and save it as "review-track.gpx"
    Then "review-track.gpx" contains the GPX track for "harbor-pass.mp4"
