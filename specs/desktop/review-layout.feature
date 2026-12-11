Feature: Switch the Review layout from the Map menu

  Background:
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane

  Scenario: Review opens with the map beside the recording
    Then Review shows the map beside the recording
    And the Map menu has "Sidebar" selected

  Scenario Outline: Select a layout from the Map menu and switch with the keyboard
    Given I resize the window to <width> by <height> pixels
    When I choose "Off" from the Map menu
    Then Review hides the map
    And the Map menu has "Off" selected
    When I choose "Picture-in-Picture" from the Map menu
    Then Review shows the map over the recording
    And the Map menu has "Picture-in-Picture" selected
    When I press "P"
    Then Review shows the map beside the recording
    And the Map menu has "Sidebar" selected

    Examples:
      | width | height |
      | 1600  | 950    |
      | 1024  | 600    |
