Feature: Export footage and tracks from the archive explorer

  Background:
    Given these indexed recordings belong to separate flights:
      | recording          | route             | recorded on | watched folder |
      | harbor-pass.mp4    | Harbor Promenade  | 2026-01-01  | Coast          |
      | harbor-evening.mp4 | South Jetty       | 2026-01-02  | Coast          |
      | ridge-survey.mp4   | Mountain Overlook | 2026-01-03  | Coast          |
    And I launch Drone Path Desktop
    And I search filenames for "harbor"
    And I set the GPS filter to "Yes"
    And I pan and zoom the Archive map to a view of Harbor Promenade and South Jetty
    And I select the flight path for "harbor-pass.mp4" on the Archive map

  Scenario: Export a map video for the selected flight from the Export menu
    When I choose "Map video…" from the Export menu on the Archive map
    Then the "Export map video" dialog shows the map preview for "harbor-pass.mp4"
    And the Archive map remains in the main pane
    When I start the export and save it as "harbor-map-video.mp4"
    Then Drone Path reports "Export finished."
    And "harbor-map-video.mp4" contains the playable map video for "harbor-pass.mp4"
    When I close the map video export dialog
    Then the Archive map has the same center and zoom as before
    And "harbor-pass.mp4" is selected in the Archive workspace
    And the filename search is still "harbor"
    And the GPS filter is still "Yes"

  Scenario Outline: Export tracks at the requested scope
    When I open "<action>" from "<source>"
    Then the "<dialog>" dialog shows "<scope note>"
    When I export a GPX track to "flights.gpx"
    Then Drone Path reports "Archive exported."
    And "flights.gpx" contains only the tracks for "<recordings>"
    When I choose "Close"
    Then the Archive map has the same center and zoom as before
    And "harbor-pass.mp4" is selected in the Archive workspace
    And the filename search is still "harbor"
    And the GPS filter is still "Yes"

    Examples:
      | action        | source                             | dialog         | scope note                                          | recordings                                            |
      | Flight track… | the Export menu on the Archive map | Export flight  | Exports the selected flight                         | harbor-pass.mp4                                       |
      | Export…       | the flight sidepane                | Export archive | Exports the recordings matching the active filters. | harbor-pass.mp4, harbor-evening.mp4, ridge-survey.mp4 |

  Scenario Outline: Export from the open player
    Given I open "harbor-pass.mp4" from the flight sidepane
    When I choose "<action>" from the File menu
    And I start the export and save it as "<output>"
    Then "<output>" contains the <content> for "harbor-pass.mp4"
    And the main pane shows the player for "harbor-pass.mp4"

    Examples:
      | action            | output               | content            |
      | Export map video… | review-map-video.mp4 | playable map video |
      | Export telemetry… | review-track.gpx     | GPX track          |
