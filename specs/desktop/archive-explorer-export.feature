Feature: Export footage and tracks from the archive explorer

  Background:
    Given a watched folder with these indexed recordings in separate flights:
      | recording          | route             |
      | harbor-pass.mp4    | Harbor Promenade  |
      | harbor-evening.mp4 | South Jetty       |
      | ridge-survey.mp4   | Mountain Overlook |
    And I launch Drone Path Desktop
    And I search filenames for "harbor"
    And I set the GPS filter to "Yes"
    And I pan and zoom the Archive map to a view of Harbor Promenade and South Jetty
    And I select the flight path for "harbor-pass.mp4" on the Archive map

  Scenario: Export an overlay video for the selected recording from the map
    When I choose "Export video…" for the selected recording on the Archive map
    Then the "Export video" dialog shows the overlay preview for "harbor-pass.mp4"
    And the Archive map remains in the main pane
    When I start the export and save it as "harbor-overlay.mp4"
    Then Drone Path reports "Export finished."
    And "harbor-overlay.mp4" is a playable overlay video for the Harbor Promenade flight
    When I close the video export dialog
    Then the Archive map has the same center, zoom, and selection as before export
    And the filename search is still "harbor" and the GPS filter is still "Yes"

  Scenario Outline: Export tracks at the requested scope
    When I open "<action>" from "<source>"
    Then the "<dialog>" dialog describes the export scope
    When I export a GPX track to "flights.gpx"
    Then Drone Path reports "Archive exported."
    And "flights.gpx" contains only the tracks for "<recordings>"
    When I choose "Done"
    Then the Archive map has the same center, zoom, and selection as before export
    And the filename search is still "harbor" and the GPS filter is still "Yes"

    Examples:
      | action        | source                | dialog         | recordings                          |
      | Export track… | the selected map path | Export flight  | harbor-pass.mp4                     |
      | Export…       | the flight sidepane   | Export archive | harbor-pass.mp4, harbor-evening.mp4 |

  Scenario Outline: Export from the open player
    Given I open "harbor-pass.mp4" from the flight sidepane
    When I choose "<action>" from the File menu
    And I complete the export to "<output>"
    Then "<output>" contains the <content> for "harbor-pass.mp4"
    And the main pane still shows the player for "harbor-pass.mp4"

    Examples:
      | action            | output             | content                |
      | Export video…     | review-overlay.mp4 | playable overlay video |
      | Export telemetry… | review-track.gpx   | GPX track              |
