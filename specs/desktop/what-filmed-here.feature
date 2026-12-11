Feature: Review a recording at a spot found on the Archive map

  Scenario: Open a point-search match and return to the same search
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    Then the point search results list "harbor-pass.mp4"
    When I open "harbor-pass.mp4" from the point search results
    Then the main pane shows the player for "harbor-pass.mp4"
    And the Review playhead is positioned near 1 second
    When I choose "Back to Overview"
    Then "What filmed here?" is still active
    And the point marker is still at "Lakeside Pier"
    And the point search results list "harbor-pass.mp4"

  Scenario: Focusing a Camera view match previews its footprint and focusing a track match clears it
    Given a watched folder with a camera-view recording "harbor-gaze.mp4" filming "Lakeside Pier" and a track-only recording "harbor-pass.mp4" along "Harbor Promenade"
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    And I focus the "Camera view" match for "harbor-gaze.mp4" in the point search results
    Then the Archive map previews the camera footprint near "Lakeside Pier"
    And the point marker is still at "Lakeside Pier"
    And the Archive map is visible beside the flight sidepane
    When I focus the "Track" match for "harbor-pass.mp4" in the point search results
    Then the Archive map clears the camera footprint preview near "Lakeside Pier"
    And the point marker is still at "Lakeside Pier"

  Scenario: Opening a Camera view match seeks Review and shows the estimated camera view
    Given a watched folder with a camera-view recording "harbor-gaze.mp4" filming "Lakeside Pier" and a track-only recording "harbor-pass.mp4" along "Harbor Promenade"
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    And I open "harbor-gaze.mp4" from the point search results
    Then the main pane shows the player for "harbor-gaze.mp4"
    And the Review playhead is positioned near 1 second
    And the Review map shows a reference pin for the searched point
    When I toggle "Camera view" on the Review map
    Then the Review map shows the estimated camera view footprint
