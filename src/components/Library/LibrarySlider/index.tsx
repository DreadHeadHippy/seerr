import LibraryCard from '@app/components/Library/LibraryCard';
import Slider from '@app/components/Slider';
import type { LibraryRow } from '@server/interfaces/api/libraryInterfaces';

/** One row of cards, in the same slider the other tabs use. */
const LibrarySlider = ({ row }: { row: LibraryRow }) => (
  <>
    <div className="slider-header">
      <div className="slider-title">
        <span>{row.title}</span>
      </div>
    </div>
    <Slider
      sliderKey={`library-${row.id}`}
      isLoading={false}
      isEmpty={row.items.length === 0}
      items={row.items.map((item) => (
        <LibraryCard key={`${row.id}-${item.externalId}`} item={item} />
      ))}
    />
  </>
);

export default LibrarySlider;
