Feature: Switch the Review layout from the player

  Background:
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane

  Scenario: Review opens with the map beside the recording
    Then Review shows the map beside the recording
    And the "Picture in picture" layout button is visible and not pressed
    And the "Picture in picture" layout button has the tooltip "Picture in picture (P)"

  Scenario Outline: Toggle Picture in picture via toolbar button, shortcut, and View menu
    Given I resize the window to <width> by <height> pixels
    When I toggle Picture in picture via "<open>"
    Then Review shows the map over the recording
    And the "Picture in picture" layout button is visible and pressed
    When I toggle Picture in picture via "<close>"
    Then Review shows the map beside the recording
    And the "Picture in picture" layout button is visible and not pressed

    Examples:
      | open               | close              | width | height |
      | Picture in picture | Picture in picture | 1600  | 950    |
      | shortcut           | View menu          | 1600  | 950    |
      | Picture in picture | shortcut           | 1024  | 600    |
      | shortcut           | View menu          | 1024  | 600    |
