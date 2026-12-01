Feature: Open an archived recording from the Archive map
  To inspect a flight after spotting its path on the map
  A desktop user can select a recording on the Archive map and open it in Review.

  Scenario: Selecting a flight path on the Archive map opens that recording in Review
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    When I launch Drone Path Desktop
    And I select the flight path for "harbor-pass.mp4" on the Archive map
    Then "harbor-pass.mp4" is selected in the Archive workspace
    When I open the selected recording from the Archive map
    Then Drone Path switches to the Review workspace for "harbor-pass.mp4"
