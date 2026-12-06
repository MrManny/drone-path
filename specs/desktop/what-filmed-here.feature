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
    When I choose "Back to map"
    Then "What filmed here?" is still active
    And the point marker is still at "Lakeside Pier"
    And the point search results list "harbor-pass.mp4"

  Scenario: Search a spot and leave the search using only the keyboard
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map using the keyboard
    And I center the Archive map on "Lakeside Pier" using the keyboard
    And I press "Enter"
    Then the point search results list "harbor-pass.mp4"
    When I press "Escape"
    And I press "Escape"
    Then "What filmed here?" is not active
    And "What filmed here?" has keyboard focus
