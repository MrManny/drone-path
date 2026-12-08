Feature: Navigate between the flight sidepane, Archive map, and Review player

  Rule: Sidepane toggling and map-path navigation with indexed recordings

    Background:
      Given a watched folder with these indexed recordings:
        | recording        | route             |
        | harbor-pass.mp4  | Harbor Promenade  |
        | ridge-survey.mp4 | Mountain Overlook |
      And I launch Drone Path Desktop

    Scenario: Collapse and expand the flight sidepane beside the Archive map
      When I collapse the flight sidepane
      Then the Archive map fills the workspace width
      When I expand the flight sidepane
      Then the Archive map is visible beside the flight sidepane

    Scenario: Collapse and expand the flight sidepane beside the player
      Given I open "harbor-pass.mp4" from the flight sidepane
      Then the player fills the workspace width
      When I expand the flight sidepane
      Then the player is visible beside the flight sidepane
      When I collapse the flight sidepane
      Then the player fills the workspace width

    Scenario: Open a recording from its map path and return to the map
      When I select the flight path for "harbor-pass.mp4" on the Archive map
      And I open the selected recording from the Archive map
      Then the main pane shows the player for "harbor-pass.mp4"
      And the player shows its per-clip mini-map and playback controls
      And the player fills the workspace width
      When I choose "Back to Overview"
      Then the Archive map is visible beside the flight sidepane

    Scenario: A collapsed sidepane stays collapsed when I return to the map
      Given I collapse the flight sidepane
      And I open "harbor-pass.mp4" using "File → Open…"
      And I expand the flight sidepane
      When I choose "Back to Overview"
      Then the Archive map fills the workspace width

  Rule: Direct file opening without watched folders

    Background:
      Given Drone Path Desktop has no watched folders configured
      And "harbor-pass.mp4" is outside the watched folder
      And I launch Drone Path Desktop
      And I resize the window to its minimum size

    Scenario: File Open collapses the sidepane and Back to Overview restores it
      When I open "harbor-pass.mp4" using "File → Open…"
      Then the player fills the workspace width
      When I choose "Back to Overview"
      Then the Archive map is visible beside the flight sidepane

    Scenario: Ctrl+O collapses the sidepane and Back to Overview restores it
      When I open "harbor-pass.mp4" using Ctrl+O
      Then the player fills the workspace width
      When I choose "Back to Overview"
      Then the Archive map is visible beside the flight sidepane

    Scenario: Opening an unreadable recording shows a dismissible notice without leaving the current player
      Given I open "harbor-pass.mp4" using "File → Open…"
      When I try to open the unreadable recording "damaged.mp4"
      Then I can see and dismiss the Review notice containing "Could not open the recording"
      And the main pane shows the player for "harbor-pass.mp4"
      And the player fills the workspace width
