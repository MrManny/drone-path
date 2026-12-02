Feature: Browse flights in the archive-first explorer

  Scenario: First launch guides me through setting up a flight archive
    Given Drone Path Desktop has no watched folders configured
    When I launch Drone Path Desktop
    Then the Archive map is visible beside the flight sidepane
    And the sidepane offers "Add folder…" and "Open file…"

  Scenario: Launching with indexed flights opens the archive explorer
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    When I launch Drone Path Desktop
    Then the flight sidepane lists both recordings
    And the Archive map initially frames both flight paths

  Scenario: Open a recording from its map path and return with the sidepane collapsed
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop
    When I collapse the flight sidepane
    Then the Archive map fills the workspace width
    When I expand the flight sidepane
    Then the flight sidepane is visible beside the Archive map
    When I select the flight path for "harbor-pass.mp4" on the Archive map
    Then "harbor-pass.mp4" is selected in the Archive workspace
    When I open the selected recording from the Archive map
    Then the main pane shows the player for "harbor-pass.mp4" with its per-clip mini-map and playback controls
    And the flight sidepane is visible beside the player
    When I collapse the flight sidepane
    Then the player fills the workspace width
    When I expand the flight sidepane
    Then the flight sidepane is visible beside the player
    When I collapse the flight sidepane and choose "Back to map"
    Then the Archive map fills the workspace width again
    When I expand the flight sidepane
    Then "harbor-pass.mp4" is still selected in the Archive workspace
