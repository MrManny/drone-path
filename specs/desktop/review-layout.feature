Feature: Switch the Review layout from the player

  Scenario Outline: Keep the Review layout button in sync with the shortcut and View menu
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane
    And I resize the window to <width> by <height> pixels
    Then Review shows the map beside the recording
    And the "Picture in picture" layout button is visible and not pressed
    And the "Picture in picture" layout button has the tooltip "Picture in picture (P)"
    When I choose "Picture in picture"
    Then Review shows the map over the recording
    And the "Picture in picture" layout button is visible and pressed
    When I choose "Picture in picture"
    Then Review shows the map beside the recording
    And the "Picture in picture" layout button is visible and not pressed
    When I press "P"
    Then Review shows the map over the recording
    And the "Picture in picture" layout button is visible and pressed
    When I choose "Picture in picture" from the View menu
    Then Review shows the map beside the recording
    And the "Picture in picture" layout button is visible and not pressed

    Examples:
      | width | height |
      | 1600  | 950    |
      | 1024  | 600    |
