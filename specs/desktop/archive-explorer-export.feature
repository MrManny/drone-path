Feature: Export footage and tracks from the archive explorer

  Background:
    Given these indexed recordings belong to separate flights:
      | recording          | route             | recorded on | watched folder |
      | harbor-pass.mp4    | Harbor Promenade  | 2026-01-01  | Coast          |
      | harbor-evening.mp4 | South Jetty       | 2026-01-02  | Coast          |
      | ridge-survey.mp4   | Mountain Overlook | 2026-01-03  | Coast          |
    And I launch Drone Path Desktop
    And I set the GPS filter to "Yes"
    And I select the flight path for "harbor-pass.mp4" on the Archive map

  Scenario: Export a map video for the selected flight from the Export menu
    When I choose "Map video…" from the Export menu on the Archive map
    Then the "Export map video" dialog shows the map preview for "harbor-pass.mp4"
    And the Archive map remains in the main pane
    When I start the export and save it as "harbor-map-video.mp4"
    Then Drone Path reports "Export finished."
    And "harbor-map-video.mp4" contains the playable map video for "harbor-pass.mp4"

  Scenario Outline: Export tracks at the requested scope
    When I open "<action>" from "<source>"
    Then the "<dialog>" dialog shows "<scope note>"
    When I export a GPX track to "flights.gpx"
    Then Drone Path reports "Archive exported."
    And "flights.gpx" contains only the tracks for "<recordings>"

    Examples:
      | action        | source                             | dialog         | scope note                                          | recordings                                            |
      | Flight track… | the Export menu on the Archive map | Export flight  | Exports the selected flight                         | harbor-pass.mp4                                       |
      | Export…       | the flight sidepane                | Export archive | Exports the recordings matching the active filters. | harbor-pass.mp4, harbor-evening.mp4, ridge-survey.mp4 |

  Scenario: Export only recordings matching the filename search
    Given I choose "Clear all"
    When I search filenames for "missing"
    Then the sidepane shows "No filenames match your search."
    And "Export…" is disabled in the flight sidepane
    When I search filenames for "harbor"
    And I open "Export…" from "the flight sidepane"
    Then the "Export archive" dialog shows "Exports the recordings matching the active filters."
    When I export a GPX track to "harbor.gpx"
    Then Drone Path reports "Archive exported."
    And "harbor.gpx" contains only the tracks for "harbor-pass.mp4, harbor-evening.mp4"
