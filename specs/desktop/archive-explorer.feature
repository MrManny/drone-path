Feature: Browse flights in the archive-first explorer

  Scenario: First launch guides me to add a watched folder
    Given Drone Path Desktop has no watched folders configured
    When I launch Drone Path Desktop
    Then the Archive map is visible beside the flight sidepane
    And the sidepane shows "Add a folder of drone recordings to browse flights and open them for review."
    And the sidepane offers "Add folder…" and "Open file…"

  Scenario: Launching with indexed flights opens the archive explorer
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    When I launch Drone Path Desktop
    Then the flight sidepane lists both recordings
    And the Archive map initially frames both flight paths
    And the Archive map shows a start bubble at the first GPS position of each recording

  Scenario: Select a recording using its start bubble
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop
    When I pan and zoom the Archive map to a view of Harbor Promenade
    Then the Archive map shows a start bubble at the first GPS position of "harbor-pass.mp4"
    When I select the start bubble for "harbor-pass.mp4" on the Archive map using the keyboard
    Then "harbor-pass.mp4" is selected in the Archive workspace

  Scenario: Expand a recording start group using the keyboard
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
      | harbor-turn.mp4 | Harbor Crossing  |
    And I launch Drone Path Desktop
    And I set the Archive map to zoom 15
    When I expand the start bubble for 2 recordings using the keyboard
    Then the visible start bubble for "harbor-pass.mp4" has keyboard focus
    When I press Enter without changing focus
    Then "harbor-pass.mp4" is selected in the Archive workspace

  Scenario: Switch Archive grouping to show a single ungrouped list
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop
    When I switch Archive grouping to "No grouping"
    Then the flight sidepane lists both recordings
    And the flight sidepane shows no date group headings
