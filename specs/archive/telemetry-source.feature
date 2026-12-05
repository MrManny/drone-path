Feature: Telemetry source priority
  To trace each flight as accurately as the recording allows
  Drone Path reads the embedded CAM meta (DVTM) track when a recording has one
  and falls back to the SRT sidecar only when it does not.

  Rule: Scanning telemetry priority

    Scenario: A recording with only a CAM meta track is indexed from that track
      Given a recording "harbor.mp4" with a CAM meta track along "Harbor Promenade"
      When I scan the recordings into the archive
      Then the recording "harbor.mp4" is indexed from its CAM meta track along "Harbor Promenade"

    Scenario: A recording with only an SRT sidecar is indexed from the sidecar
      Given a recording "ridge.mp4" without a CAM meta track
      And the recording "ridge.mp4" has an SRT sidecar along "Alpine Ridge"
      When I scan the recordings into the archive
      Then the recording "ridge.mp4" is indexed from its SRT sidecar along "Alpine Ridge"

    Scenario: The CAM meta track wins over a conflicting SRT sidecar
      Given a recording "harbor.mp4" with a CAM meta track along "Harbor Promenade"
      And the recording "harbor.mp4" has an SRT sidecar along "Alpine Ridge"
      When I scan the recordings into the archive
      Then the recording "harbor.mp4" is indexed from its CAM meta track along "Harbor Promenade"

    Scenario: A recording without any telemetry is indexed without a route
      Given a recording "plain.mp4" without a CAM meta track
      When I scan the recordings into the archive
      Then the recording "plain.mp4" is indexed without telemetry

    Scenario: A CAM meta track without GPS fixes does not fall back to the SRT sidecar
      Given a recording "indoor.mp4" with a CAM meta track without GPS fixes
      And the recording "indoor.mp4" has an SRT sidecar along "Alpine Ridge"
      When I scan the recordings into the archive
      Then the recording "indoor.mp4" is indexed from its CAM meta track without GPS fixes

    Scenario: An SRT sidecar without cues fails indexing
      Given a recording "blank.mp4" without a CAM meta track
      And the recording "blank.mp4" has an SRT sidecar without cues
      When I scan the recordings into the archive
      Then indexing the recording "blank.mp4" fails with "SRT sidecar has no cues"

  Rule: Rendering telemetry errors

    Scenario: Rendering a recording without any telemetry fails
      Given a recording "plain.mp4" without a CAM meta track
      When I render the recording "plain.mp4"
      Then the render fails with "no telemetry found: no CAM meta (DVTM) stream and no .SRT sidecar"

    Scenario: Rendering a recording whose CAM meta track has no GPS fixes fails without falling back to SRT
      Given a recording "indoor.mp4" with a CAM meta track without GPS fixes
      And the recording "indoor.mp4" has an SRT sidecar along "Alpine Ridge"
      When I render the recording "indoor.mp4"
      Then the render fails with "no telemetry found: the CAM meta (DVTM) stream has no GPS fix pairs"

    Scenario: Rendering a recording with an empty SRT sidecar fails
      Given a recording "blank.mp4" without a CAM meta track
      And the recording "blank.mp4" has an SRT sidecar without cues
      When I render the recording "blank.mp4"
      Then the render fails with "SRT sidecar has no cues"
