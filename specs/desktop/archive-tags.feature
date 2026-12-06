Feature: Tag recordings in the Archive sidebar

  Background:
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop

  Scenario: Add a tag to a selected recording
    When I edit the tags for "harbor-pass.mp4"
    Then "harbor-pass.mp4" is selected in the Archive workspace
    When I add the recording tag "Castle"
    Then the flight sidepane shows the "Castle" tag chip

  Scenario: Remove a recording tag
    When I edit the tags for "harbor-pass.mp4"
    And I add the recording tag "Castle"
    And I remove the recording tag "Castle"
    Then the flight sidepane no longer shows the "Castle" tag chip

  Scenario: Find recordings by tag
    When I edit the tags for "ridge-survey.mp4"
    And I add the recording tag "Castle gardens"
    And I edit the tags for "harbor-pass.mp4"
    And I add the recording tag "Castle"
    And I search filenames or tags for "castle"
    Then all two flights are listed and mapped
    When I filter by the "Castle" tag chip
    Then only the flight for "harbor-pass.mp4" is listed and mapped
