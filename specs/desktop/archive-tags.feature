Feature: Tag recordings in the Archive sidebar

  Background:
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |

  Scenario: Add a tag to a recording
    Given I launch Drone Path Desktop
    When I edit the tags for "harbor-pass.mp4"
    And I add the recording tag "Castle"
    Then the flight sidepane shows the "Castle" tag chip
    And the archive stores the tag "Castle" for "harbor-pass.mp4"

  Scenario: Remove a recording tag
    Given "harbor-pass.mp4" is tagged "Castle"
    And I launch Drone Path Desktop
    When I edit the tags for "harbor-pass.mp4"
    And I remove the recording tag "Castle"
    Then the flight sidepane no longer shows the "Castle" tag chip
    And the archive no longer stores the tag "Castle" for "harbor-pass.mp4"

  Scenario: Find recordings by tag
    Given "ridge-survey.mp4" is tagged "Castle gardens"
    And "harbor-pass.mp4" is tagged "Castle"
    And I launch Drone Path Desktop
    When I search filenames or tags for "castle"
    Then all two flights are listed and mapped
    When I filter by the "Castle" tag chip
    Then only the flight for "harbor-pass.mp4" is listed and mapped

  Scenario: Pick a tag from the search suggestions
    Given "ridge-survey.mp4" is tagged "Castle gardens"
    And "harbor-pass.mp4" is tagged "Castle"
    And I launch Drone Path Desktop
    When I search filenames or tags for "cas"
    Then all two flights are listed and mapped
    When I pick the "Castle" tag from the search suggestions
    Then only the flight for "harbor-pass.mp4" is listed and mapped
