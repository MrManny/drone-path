Feature: Display Review map credits in the playback bar

  Background:
    Given a watched folder with these indexed recordings:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    And I launch Drone Path Desktop
    And I open "harbor-pass.mp4" from the flight sidepane

  Scenario Outline: Review keeps map credits in the playback bar across split and PiP
    Given the Review layout is "<layout>"
    Then the Review map contains no attribution links or credit text
    And the playback bar shows the "Map credits" button beside the "Imagery © Esri" credit

    Examples:
      | layout             |
      | split view         |
      | Picture in picture |

  Scenario: Activating Map credits opens the layer credits popover and Escape restores focus
    When I choose "Map credits"
    Then the "Map credits" popover lists the "Imagery" credit linking to "https://www.esri.com/"
    When I press "Escape"
    Then the "Map credits" popover is closed
    And focus returns to the "Map credits" button
