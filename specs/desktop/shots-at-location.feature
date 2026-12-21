Feature: Compare and review shots of a location in Desktop
  To pick the best pass over a landmark and inspect its framing
  Drone Path Desktop compares continuous shots in the Atlas Landmark panel and opens them at the chosen pass in Review.

  Scenario: Compare separate passes in the Atlas Landmark panel
    Given a watched folder with "pier.mp4" having two smooth glides filming "Lakeside Pier" and "flyby.mp4" facing away
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    Then the Landmark panel lists only shots from "pier.mp4" and never "flyby.mp4":
      | start | end  | mean center distance |
      | 30 s  | 36 s | ~10%                 |
      | 10 s  | 13 s | ~40%                 |
    When I sort the shots by "Longest"
    And I sort the shots by "Centered"
    Then the Landmark panel puts the 30 to 36 second shot from "pier.mp4" first

  Scenario: Find usable shots on a disconnected drive
    Given the indexed drive is disconnected
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    Then the Landmark panel lists offline shots from "pier.mp4":
      | start | end  |
      | 30 s  | 36 s |
      | 10 s  | 13 s |

  Scenario: Missing camera data interrupts a pass
    Given the camera samples at 32 and 33 seconds in "pier.mp4" are unavailable
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    Then the Landmark panel lists shots from "pier.mp4":
      | start | end  |
      | 34 s  | 36 s |
      | 30 s  | 31 s |
      | 10 s  | 13 s |

  Scenario: Review the second pass
    Given a watched folder with "pier.mp4" having two smooth glides filming "Lakeside Pier" and "flyby.mp4" facing away
    When I launch Drone Path Desktop
    And I start a point-in-view search on the Archive map
    And I click "Lakeside Pier" on the Archive map
    And I click the 30 to 36 second shot for "pier.mp4" in the Landmark panel
    Then Review opens "pier.mp4" paused between 30 and 36 seconds
    And the Review timeline highlights 30 to 36 seconds
    And the Review map shows a reference pin for the searched point
    And the Review timeline shows a smooth glide and the estimated distance from frame center for 30 to 36 seconds
