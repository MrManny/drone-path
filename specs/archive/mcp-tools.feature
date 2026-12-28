Feature: Query the archive through the MCP server
  To let AI agents explore footage without the desktop app
  Drone Path serves archive tools over a stdio MCP server.

  Scenario: The MCP server offers the archive, clip, and rendering tools
    When an MCP client lists the available tools
    Then the MCP server offers these tools:
      | tool                       |
      | archive_scan               |
      | archive_list_clips         |
      | archive_list_flights       |
      | archive_find_at_point      |
      | archive_list_segments      |
      | archive_analyze_sharpness  |
      | archive_get_sharpness      |
      | clip_get_telemetry         |
      | clip_extract_keyframes     |
      | clip_extract_contact_sheet |
      | export_markers             |
      | render_map_video           |

  Scenario: An agent lists archived clips
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
      | alpine-ridge.mp4   | Alpine Ridge     |
    When an MCP client calls "archive_list_clips"
    Then the MCP tool result lists these recordings:
      | recording          |
      | alpine-ridge.mp4   |
      | harbor-morning.mp4 |

  Scenario: An agent lists only offline clips
    Given an archive containing these indexed recordings:
      | recording          | route            | availability |
      | harbor-morning.mp4 | Harbor Promenade | online       |
      | offline-pass.mp4   | South Jetty      | offline      |
    When an MCP client calls "archive_list_clips" with:
      """
      { "availability": "offline" }
      """
    Then the MCP tool result lists these recordings:
      | recording        |
      | offline-pass.mp4 |

  Scenario: An agent finds recordings at a point
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
      | jetty-run.mp4      | South Jetty      |
      | alpine-ridge.mp4   | Alpine Ridge     |
    When an MCP client calls "archive_find_at_point" within 150 meters of "Lakeside Pier"
    Then the MCP tool result lists these recordings:
      | recording          |
      | harbor-morning.mp4 |
      | jetty-run.mp4      |

  Scenario: An agent finds nothing far from every flight path
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
    When an MCP client calls "archive_find_at_point" within 150 meters of "Open Water"
    Then the MCP tool result lists no recordings

  Scenario: An agent lists the smoothest shot segments first
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
      | jetty-run.mp4      | South Jetty      |
    And the archived recording "harbor-morning.mp4" has these shot segments:
      | shot  | start | end | smoothness |
      | hover | 0     | 1   | 0.4        |
    And the archived recording "jetty-run.mp4" has these shot segments:
      | shot  | start | end | smoothness |
      | hover | 0.5   | 2   | 0.9        |
    When an MCP client calls "archive_list_segments" with:
      """
      { "segmentType": "hover" }
      """
    Then the MCP tool result lists these shot segments:
      | recording          | shot  | start | end |
      | jetty-run.mp4      | hover | 0.5   | 2   |
      | harbor-morning.mp4 | hover | 0     | 1   |

  Scenario: An agent reads a stored sharpness timeline
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
    And the archived recording "harbor-morning.mp4" has this stored sharpness timeline:
      | time | sharpness | edge coverage |
      | 0    | 4.5       | 0.2           |
      | 1    | 6.25      | 0.3           |
    When an MCP client calls "archive_get_sharpness" for the recording "harbor-morning.mp4"
    Then the MCP tool result reports:
      | field                    | value                |
      | clipPath                 | "harbor-morning.mp4" |
      | analyzed                 | true                 |
      | totalSamples             | 2                    |
      | samples.1.sharpnessScore | 6.25                 |

  Scenario: An agent reads sharpness of a recording that was never analyzed
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
    When an MCP client calls "archive_get_sharpness" for the recording "harbor-morning.mp4"
    Then the MCP tool result reports:
      | field        | value |
      | analyzed     | false |
      | totalSamples | 0     |

  Scenario: An agent asks for sharpness of a recording that is not archived
    When an MCP client calls "archive_get_sharpness" for the recording "unknown.mp4"
    Then the MCP tool call fails with "clip is not indexed in archive"

  Scenario: An agent finds a real recording at a point and extracts a keyframe from its telemetry
    Given an archive of real recordings inside the MCP allowed root:
      | recording        | route            |
      | harbor-pass.mp4  | Harbor Promenade |
      | alpine-ridge.mp4 | Alpine Ridge     |
    When an MCP client finds a recording with "archive_find_at_point" within 150 meters of "Lakeside Pier"
    And reads that recording's sampled telemetry with "clip_get_telemetry"
    And extracts a keyframe at a non-zero returned sample time with "clip_extract_keyframes" into "keyframes"
    Then the sampled telemetry follows "Harbor Promenade"
    And "clip_extract_keyframes" reports 1 keyframe at that sample time
    And the reported keyframe file in "keyframes" is a decodable JPEG

  Scenario: An agent generates a contact sheet for a real recording
    Given an archive of real recordings inside the MCP allowed root:
      | recording       | route            |
      | harbor-pass.mp4 | Harbor Promenade |
    When an MCP client finds a recording with "archive_find_at_point" within 150 meters of "Lakeside Pier"
    And extracts a 2x2 contact sheet with "clip_extract_contact_sheet" to "sheets/overview.jpg"
    Then "clip_extract_contact_sheet" reports a 2x2 grid of 4 tiles
    And the reported contact sheet file in "sheets" is a decodable JPEG

  Rule: Clip extraction keeps existing images unless overwriting is allowed

    Scenario: An agent cannot overwrite a keyframe it already extracted
      Given an archive of real recordings inside the MCP allowed root:
        | recording       | route            |
        | harbor-pass.mp4 | Harbor Promenade |
      When an MCP client finds a recording with "archive_find_at_point" within 150 meters of "Lakeside Pier"
      And reads that recording's sampled telemetry with "clip_get_telemetry"
      And extracts a keyframe at a non-zero returned sample time with "clip_extract_keyframes" into "keyframes"
      And extracts the same keyframe again with "clip_extract_keyframes"
      Then the MCP tool call fails with "refusing to overwrite existing keyframe output file"
      And the reported keyframe file in "keyframes" is a decodable JPEG

    Scenario: An agent cannot overwrite a contact sheet it already generated
      Given an archive of real recordings inside the MCP allowed root:
        | recording       | route            |
        | harbor-pass.mp4 | Harbor Promenade |
      When an MCP client finds a recording with "archive_find_at_point" within 150 meters of "Lakeside Pier"
      And extracts a 2x2 contact sheet with "clip_extract_contact_sheet" to "sheets/overview.jpg"
      And extracts the same contact sheet again with "clip_extract_contact_sheet"
      Then the MCP tool call fails with "refusing to overwrite existing contact sheet output file"
      And the reported contact sheet file in "sheets" is a decodable JPEG

  Rule: Strict input validation

    Scenario Outline: Invalid tool arguments are rejected
      When an MCP client calls "<tool>" with:
        """
        <payload>
        """
      Then the MCP tool call fails with '<error>'

      Examples:
        | tool               | payload                                                | error                                    |
        | archive_list_clips | { "since": "2026-06-01" }                              | Unrecognized key: "since"                |
        | archive_list_clips | { "after": "2026-06-01", "afterMs": 1780272000000 }    | specify either after or afterMs, not both |
        | export_markers     | { "outputPath": "markers.csv", "ranges": [], "filters": {} } | specify either ranges or filters, not both |
