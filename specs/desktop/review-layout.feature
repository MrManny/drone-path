Feature: Switch the Review layout from View → Map layout

  Background:
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane

  Scenario: Review opens with the map beside the recording
    Then Review shows the map beside the recording
    And View → Map layout has "Beside video" selected

  Scenario Outline: Select a layout from View → Map layout and switch with the keyboard
    Given I resize the window to <width> by <height> pixels
    When I choose "Hidden" from View → Map layout
    Then Review hides the map
    And View → Map layout has "Hidden" selected
    When I choose "Picture-in-picture" from View → Map layout
    Then Review shows the map over the recording
    And View → Map layout has "Picture-in-picture" selected
    When I press "P"
    Then Review shows the map beside the recording
    And View → Map layout has "Beside video" selected

    Examples:
      | width | height |
      | 1600  | 950    |
      | 1024  | 600    |
