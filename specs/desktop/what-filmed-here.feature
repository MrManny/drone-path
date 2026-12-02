Feature: Jump to timestamp from What filmed here search
  To inspect the moment a recording passed near a spot
  A desktop user can use "What filmed here?" on the Archive map and jump straight to that timestamp in Review.

  Scenario: Picking a point-in-view match opens the recording at the matched timestamp
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    Then the point search results list "harbor-pass.mp4"
    When I open "harbor-pass.mp4" from the point search results
    Then Drone Path switches to the Review workspace for "harbor-pass.mp4"
    And the Review playhead is positioned near 1 second
