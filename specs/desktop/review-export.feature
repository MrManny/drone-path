Feature: Export map video and telemetry from the Review player

  Background:
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane

  Scenario Outline: Export from the open player
    When I choose "<action>" from the File menu
    And I start the export and save it as "<output>"
    Then "<output>" contains the <content> for "harbor-pass.mp4"
    And the main pane shows the player for "harbor-pass.mp4"

    Examples:
      | action            | output               | content            |
      | Export map video… | review-map-video.mp4 | playable map video |
      | Export telemetry… | review-track.gpx     | GPX track          |

  Scenario: Correct invalid dimensions before exporting a map video
    When I choose "Export map video…" from the File menu
    And I enter "63" in the map video "Width" field
    Then the "Export map video" dialog shows "Must be at least 64 px."
    And Start export is disabled
    When I enter "63" in the map video "Height" field
    And I enter "64" in the map video "Height" field
    Then the "Export map video" dialog shows "Must be at least 64 px."
    And Start export is disabled
    When I enter "64" in the map video "Width" field
    Then Start export is enabled
