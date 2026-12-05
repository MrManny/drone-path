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
    When I open "harbor-pass.mp4" from the flight sidepane
    Then the player fills the workspace width
    When I expand the flight sidepane
    Then the player is visible beside the flight sidepane
    When I collapse the flight sidepane
    Then the player fills the workspace width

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
    And the player fills the workspace width
    When I choose "Back to map"
    Then the Archive map is visible beside the flight sidepane
    And "harbor-pass.mp4" is selected in the Archive workspace

  Scenario: A collapsed sidepane stays collapsed when I return to the map
    Given a watched folder with these indexed recordings:
      | recording        | route             |
      | harbor-pass.mp4  | Harbor Promenade  |
      | ridge-survey.mp4 | Mountain Overlook |
    And I launch Drone Path Desktop
    When I collapse the flight sidepane
    And I open "harbor-pass.mp4" using "File → Open…"
    Then the player fills the workspace width
    When I expand the flight sidepane
    And I choose "Back to map"
    Then the Archive map fills the workspace width

  Scenario: File Open and Ctrl+O collapse the sidepane without hiding Review notices
    Given Drone Path Desktop has no watched folders configured
    And "harbor-pass.mp4" is outside the watched folder
    And I launch Drone Path Desktop
    And I resize the window to its minimum size
    When I open "harbor-pass.mp4" using "File → Open…"
    Then the player fills the workspace width
    When I try to open the unreadable recording "damaged.mp4"
    Then I can see and dismiss the Review notice containing "Could not open the recording"
    And the main pane shows the player for "harbor-pass.mp4"
    And the player fills the workspace width
    When I choose "Back to map"
    Then the Archive map is visible beside the flight sidepane
    When I open "harbor-pass.mp4" using Ctrl+O
    Then the player fills the workspace width
    When I choose "Back to map"
    Then the Archive map is visible beside the flight sidepane
    When I collapse the flight sidepane
    And I open "harbor-pass.mp4" using Ctrl+O
    Then the player fills the workspace width
    When I expand the flight sidepane
    And I choose "Back to map"
    Then the Archive map fills the workspace width
