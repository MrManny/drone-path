Feature: Browse flights in the archive-first explorer

  Scenario: First launch guides me to add a watched folder
    Given Drone Path Desktop has no watched folders configured
    When I launch Drone Path Desktop
    Then the Archive map is visible beside the flight sidepane
    And the sidepane shows "Add a folder of drone recordings to browse flights and open any clip for review."
    And the sidepane offers "Add folder…" and "Open file…"

  Scenario: Launching with indexed flights opens the archive explorer
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    When I launch Drone Path Desktop
    Then the flight sidepane lists both recordings
    And the Archive map initially frames both flight paths

  Scenario: Collapse and expand the flight sidepane beside the Archive map
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop
    When I collapse the flight sidepane
    Then the Archive map fills the workspace width
    When I expand the flight sidepane
    Then the Archive map is visible beside the flight sidepane

  Scenario: Collapse and expand the flight sidepane beside the player
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane
    When I collapse the flight sidepane
    Then the player fills the workspace width
    When I expand the flight sidepane
    Then the player is visible beside the flight sidepane

  Scenario: Open a recording from its map path and return to the map
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop
    When I select the flight path for "harbor-pass.mp4" on the Archive map
    Then "harbor-pass.mp4" is selected in the Archive workspace
    When I open the selected recording from the Archive map
    Then the main pane shows the player for "harbor-pass.mp4"
    And the player shows its per-clip mini-map and playback controls
    And the player is visible beside the flight sidepane
    When I choose "Back to map"
    Then the Archive map is visible beside the flight sidepane
    And "harbor-pass.mp4" is selected in the Archive workspace

  Scenario: A collapsed sidepane stays collapsed when I return to the map
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane
    And I collapse the flight sidepane
    When I choose "Back to map"
    Then the Archive map fills the workspace width
