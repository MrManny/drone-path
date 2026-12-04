Feature: Keep my place while reviewing recordings

  Scenario: Return to the same filtered map after reviewing a recording
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop
    And I search filenames for "harbor"
    And I set the GPS filter to "Yes"
    And I pan and zoom the Archive map to a view of Harbor Promenade
    And I select the flight path for "harbor-pass.mp4" on the Archive map
    When I open the selected recording from the Archive map
    Then the main pane shows the player for "harbor-pass.mp4"
    When I choose "Back to map"
    Then the Archive map has the same center and zoom as before
    And the filename search is still "harbor"
    And the GPS filter is still "Yes"
    And only the flight for "harbor-pass.mp4" is listed and mapped
    And "harbor-pass.mp4" is selected in the Archive workspace

  Scenario: Switch clips directly from the flight sidepane
    Given 12 indexed GPS flights named "survey-01.mp4" through "survey-12.mp4", recorded one day apart in that order
    And I launch Drone Path Desktop
    And I search filenames for "survey"
    And I set the GPS filter to "Yes"
    And I scroll the flight sidepane until "survey-07.mp4" and "survey-08.mp4" are visible
    When I open "survey-07.mp4" from the flight sidepane
    Then the main pane shows the player for "survey-07.mp4"
    And the player fills the workspace width
    When I expand the flight sidepane
    And I open "survey-08.mp4" from the flight sidepane
    Then the main pane shows the player for "survey-08.mp4"
    And the player fills the workspace width
    When I expand the flight sidepane
    Then the flight sidepane keeps its scroll position
    And the filename search is still "survey"
    And the GPS filter is still "Yes"

  Scenario: Open a standalone recording while browsing indexed flights
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And "standalone.mp4" is outside the watched folder
    And I launch Drone Path Desktop
    And I set the GPS filter to "Yes"
    And I pan and zoom the Archive map to a view of Harbor Promenade
    And I select the flight path for "harbor-pass.mp4" on the Archive map
    When I open "standalone.mp4" using "File → Open…"
    Then the main pane shows the player for "standalone.mp4"
    When I choose "Back to map"
    Then the configured watched folders and indexed recordings are the same as before
    And the Archive map has the same center and zoom as before
    And the GPS filter is still "Yes"
    And "harbor-pass.mp4" is selected in the Archive workspace
