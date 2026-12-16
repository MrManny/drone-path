Feature: Find continuous shots of a location in the archive
  To compare repeated passes over a landmark
  Drone Path searches the archive for continuous camera-view shots across CLI and MCP.

  Background:
    Given "pier.mp4" has two smooth glides with "Lakeside Pier" in the estimated camera view:
      | start | end  | mean distance from frame center |
      | 10 s  | 13 s | 40%                             |
      | 30 s  | 36 s | 10%                             |
    And "flyby.mp4" passes over "Lakeside Pier" with the camera facing away

  Scenario Outline: Compare separate passes across CLI and MCP
    When I search for shots of "Lakeside Pier" in <interface>
    Then <interface> returns only shots from "pier.mp4" matching:
      | start | end  | motion       | mean center distance |
      | 30 s  | 36 s | smooth-glide | ~10%                 |
      | 10 s  | 13 s | smooth-glide | ~40%                 |
    When I search for shots of "Lakeside Pier" sorted by "closest-to-center" in <interface>
    Then <interface> returns the 30 to 36 second shot first

    Examples:
      | interface |
      | CLI       |
      | MCP       |

  Scenario Outline: Find a usable shot on a disconnected drive
    Given the indexed drive is disconnected
    When I search for shots of "Lakeside Pier" lasting at least 4 seconds in <interface>
    Then <interface> returns only the 30 to 36 second shot from "pier.mp4" marked "offline"

    Examples:
      | interface |
      | CLI       |
      | MCP       |

  Scenario Outline: Missing camera data interrupts a pass
    Given the camera samples at 32 and 33 seconds in "pier.mp4" are unavailable
    When I search for shots of "Lakeside Pier" lasting at least 4 seconds in <interface>
    Then <interface> returns no matching shots

    Examples:
      | interface |
      | CLI       |
      | MCP       |
