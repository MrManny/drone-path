Feature: Jump to a moment from the Review map flight path

  Background:
    Given a watched folder with these indexed recordings:
      | recording         | route            |
      | harbor-pass.mp4   | Harbor Promenade |
      | harbor-cross.mp4  | Harbor Crossing  |
    And I launch Drone Path Desktop

  Scenario: Hovering the flight path shows the time at that point
    Given I open "harbor-pass.mp4" from the flight sidepane
    When I hover the flight path on the Review map at 1 second
    Then the Review map labels the hovered point "0:01"
    And the video is at 0 seconds

  Scenario: Clicking the flight path seeks the video
    Given I open "harbor-pass.mp4" from the flight sidepane
    When I click the flight path on the Review map at 1 second
    Then the video is at 1 second

  Scenario: Clicking the flight path seeks the video in picture in picture
    Given I open "harbor-pass.mp4" from the flight sidepane
    And I choose "Picture-in-picture" from View → Map layout
    When I click the flight path on the Review map at 1 second
    Then the video is at 1 second

  Scenario: Clicking the flight path while playing keeps playing from there
    Given I open "harbor-pass.mp4" from the flight sidepane
    When I start playback
    And I click the flight path on the Review map at 1 second
    Then the video keeps playing from 1 second

  Scenario: Dragging across the flight path does not seek
    Given I open "harbor-pass.mp4" from the flight sidepane
    When I drag across the flight path on the Review map at 1 second
    Then the video is at 0 seconds

  Scenario Outline: Where the path crosses itself, a click picks the pass nearest the playhead
    Given I open "harbor-cross.mp4" from the flight sidepane
    And the playhead is at <playhead> seconds
    When I click the flight path on the Review map where it passes at 0.5 and 1.75 seconds
    Then the video is at <seek> seconds

    Examples:
      | playhead | seek |
      | 0.1      | 0.5  |
      | 1.9      | 1.75 |
