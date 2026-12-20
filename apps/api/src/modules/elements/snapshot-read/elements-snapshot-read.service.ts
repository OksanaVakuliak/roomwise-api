import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  layoutRoom,
  type RoomConfiguration,
  resolveRoomElements,
  type SnapshotElements,
  SnapshotElementsSchema,
} from '@roomwise/calc-engine';
import { PublicElementsService } from '../public/public-elements.service';

export type SnapshotElementsRoom = Pick<
  RoomConfiguration,
  'clientId' | 'roomTypeCode' | 'lengthM' | 'widthM' | 'heightM' | 'elements'
>;

@Injectable()
export class ElementsSnapshotReadService {
  private readonly logger = new Logger(ElementsSnapshotReadService.name);

  constructor(
    @Inject(PublicElementsService)
    private readonly elements: PublicElementsService,
  ) {}

  async read(
    rooms: SnapshotElementsRoom[],
  ): Promise<SnapshotElements | undefined> {
    const catalog = await this.elements.get();
    const usedTypeIds = new Set<string>();

    const layouts = rooms.map((room) => {
      const resolved = resolveRoomElements(room, catalog);
      for (const element of resolved) {
        usedTypeIds.add(element.typeId);
      }

      return {
        roomClientId: room.clientId,
        layout: layoutRoom({ room, elements: resolved, catalog }),
      };
    });

    const parsed = SnapshotElementsSchema.safeParse({
      wallThicknessMm: catalog.settings.wallThicknessMm,
      types: catalog.types
        .filter((type) => usedTypeIds.has(type.id))
        .map(({ id, kind, name }) => ({ id, kind, name })),
      rooms: layouts,
    });

    if (!parsed.success) {
      this.logger.warn('Skipping invalid snapshot elements');
      return undefined;
    }

    return parsed.data;
  }
}
