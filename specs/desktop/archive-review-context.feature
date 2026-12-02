Feature: Keep my place while reviewing recordings

  Background:
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop

  Scenario: Return to the same filtered map after reviewing a recording
    Given I search filenames for "harbor"
    And I set the GPS filter to "Yes"
    And I pan and zoom the Archive map to a view of Harbor Promenade
    And I select the flight path for "harbor-pass.mp4" on the Archive map
    When I open the selected recording from the Archive map
    Then the main pane shows the player for "harbor-pass.mp4"
    When I choose "Back to map"
    Then the Archive map restores the center and zoom from before review
    And the filename search is still "harbor" and the GPS filter is still "Yes"
    And only the flight for "harbor-pass.mp4" is listed and mapped
    And "harbor-pass.mp4" is selected in the Archive workspace

  Scenario: Switch clips directly from the flight sidepane
    Given the archive also contains enough GPS-equipped flights with hyphenated filenames to make the sidepane scroll
    And the flights for "harbor-pass.mp4" and "ridge-survey.mp4" are adjacent in the flight sidepane
    And I set the GPS filter to "Yes" and search filenames for "-"
    And the flight cards for "harbor-pass.mp4" and "ridge-survey.mp4" are expanded and visible in a scrolled sidepane
    When I open "harbor-pass.mp4" from the flight sidepane
    Then the main pane shows the player for "harbor-pass.mp4"
    When I open "ridge-survey.mp4" from the flight sidepane
    Then the main pane shows the player for "ridge-survey.mp4"
    And the sidepane retains its scroll position and both flight cards remain expanded
    And the filename search is still "-" and the GPS filter is still "Yes"

  Scenario: Open a standalone recording while browsing indexed flights
    Given "standalone.mp4" is outside the watched folder
    And I set the GPS filter to "Yes"
    And I pan and zoom the Archive map to a view of Harbor Promenade
    And I select the flight path for "harbor-pass.mp4" on the Archive map
    When I open "standalone.mp4" using "File → Open…"
    Then the main pane shows the player for "standalone.mp4"
    When I choose "Back to map"
    Then the configured watched folders and indexed recordings are the same as before
    And the Archive map restores the center and zoom from before review
    And the GPS filter is still "Yes"
    And "harbor-pass.mp4" is selected in the Archive workspace
